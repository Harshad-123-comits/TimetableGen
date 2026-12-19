const mongoose = require('mongoose');
const { Division, Batch } = require('../models/AcademicHierarchy');
const { Subject, TeachingSession } = require('../models/Subject');
const { Faculty, FacultyAvailability, FacultyLeave } = require('../models/Faculty');
const Resource = require('../models/Resource');
const CollegeConfig = require('../models/CollegeConfig');
const Constraint = require('../models/Constraint');
const Timetable = require('../models/Timetable');
const constraintConflictAnalyzer = require('./constraintConflictAnalyzer');
const { isSolverSupported } = require('./constraintRegistry');
const { getWeekdayFromDate } = require('../utils/timezone');
const { timeToMinutes } = require('./timetableValidator');

const hasBreakOrGap = (pA, pB, breaks) => {
  if (!pA || !pB) return true;
  if (pA.endTime !== pB.startTime) return true;
  const aEnd = timeToMinutes(pA.endTime);
  const bStart = timeToMinutes(pB.startTime);
  return breaks.some((b) => timeToMinutes(b.startTime) < bStart && timeToMinutes(b.endTime) > aEnd);
};

function getAvailableSlotsForConfig(config) {
  const days = config?.workingDays || [];
  const teachingPeriods = [...(config?.periods || [])]
    .filter((p) => p.enabled !== false && (p.type || 'TEACHING') === 'TEACHING')
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
  const dsMap = new Map((config?.daySchedules || []).map((ds) => [ds.day, new Set(ds.enabledPeriodIds || [])]));
  const breaks = config?.breaks || [];

  let total = 0;
  let maxContiguousBlock = 0;
  const slotsByDay = new Map();
  for (const day of days) {
    const allowedSet = dsMap.get(day);
    const dayPeriods = allowedSet && allowedSet.size > 0
      ? teachingPeriods.filter((p) => allowedSet.has(p.id || p._id?.toString() || p.name))
      : teachingPeriods;
    slotsByDay.set(day, dayPeriods);
    total += dayPeriods.length;

    if (dayPeriods.length > 0) {
      let runLen = 1;
      for (let i = 0; i < dayPeriods.length - 1; i++) {
        if (hasBreakOrGap(dayPeriods[i], dayPeriods[i + 1], breaks)) {
          if (runLen > maxContiguousBlock) maxContiguousBlock = runLen;
          runLen = 1;
        } else {
          runLen += 1;
        }
      }
      if (runLen > maxContiguousBlock) maxContiguousBlock = runLen;
    }
  }
  return { total, teachingPeriods, slotsByDay, maxContiguousBlock };
}

/**
 * Returns a read-only Master Data summary for a selected context.
 */
async function getContextSummary(academicContext) {
  const { semesterId, departmentId, divisionIds = [] } = academicContext || {};
  const divObjectIds = (divisionIds || []).filter((id) => mongoose.Types.ObjectId.isValid(id));

  const [config, divisions, batches, subjects, sessions, faculty, resources, fixedTimetables] = await Promise.all([
    CollegeConfig.findOne({ isActive: true }).lean(),
    Division.find({ _id: { $in: divObjectIds }, isActive: true }).lean(),
    Batch.find({ divisionId: { $in: divObjectIds }, isActive: true }).lean(),
    Subject.find({ divisionId: { $in: divObjectIds }, isActive: true })
      .populate('eligibleFacultyIds', 'name employeeId')
      .lean(),
    TeachingSession.find({ divisionId: { $in: divObjectIds } }).lean(),
    Faculty.find({ isActive: true, ...(departmentId ? { departmentId } : {}) }).lean(),
    Resource.find({ isActive: true }).lean(),
    semesterId
      ? Timetable.find({
          $or: [
            { status: 'PUBLISHED', 'academicContext.semesterId': semesterId },
            { status: 'EXTERNAL_FIXED', 'academicContext.semesterId': semesterId },
            { isFixed: true, 'academicContext.semesterId': semesterId },
          ],
        })
          .select('status isFixed sourceLabel version entries academicContext')
          .lean()
      : Promise.resolve([]),
  ]);

  const teachingPeriods = (config?.periods || []).filter(
    (p) => p.enabled !== false && (p.type || 'TEACHING') === 'TEACHING'
  );

  return {
    configuration: config
      ? {
          name: config.name,
          workingDays: config.workingDays || [],
          periodCount: teachingPeriods.length,
          breakCount: (config.breaks || []).length,
          daySchedules: config.daySchedules || [],
        }
      : null,
    divisions: divisions.map((d) => ({
      _id: d._id,
      name: d.name,
      year: d.year,
      batches: batches.filter((b) => String(b.divisionId) === String(d._id)),
    })),
    subjects: subjects.map((s) => ({
      _id: s._id,
      name: s.name,
      code: s.code,
      type: s.type,
      requiredPeriodsPerWeek: s.requiredPeriodsPerWeek,
      periodsPerSession: s.periodsPerSession,
      divisionId: s.divisionId,
      eligibleFacultyCount: (s.eligibleFacultyIds || []).length,
    })),
    sessionCount: sessions.length,
    faculty: faculty.map((f) => ({
      _id: f._id,
      name: f.name,
      employeeId: f.employeeId,
      maxHoursPerDay: f.maxHoursPerDay,
      maxHoursPerWeek: f.maxHoursPerWeek,
    })),
    resources: resources.map((r) => ({
      _id: r._id,
      name: r.name,
      code: r.code,
      resourceCategory: r.resourceCategory,
      capacity: r.capacity,
      workstations: r.workstations || 0,
    })),
    fixedTimetables: fixedTimetables.map((tt) => ({
      _id: tt._id,
      status: tt.status,
      isFixed: Boolean(tt.isFixed),
      sourceLabel: tt.sourceLabel,
      version: tt.version,
      entryCount: (tt.entries || []).length,
    })),
  };
}

/**
 * Runs deterministic scheduling pre-checks for a context.
 * ERRORs block generation; WARNINGs do not.
 */
async function runPrecheck(academicContext) {
  const { semesterId, divisionIds = [] } = academicContext || {};
  const items = [];

  const addItem = (severity, code, message, entity, suggestedFix, link) => {
    items.push({ severity, code, message, entity, suggestedFix, link });
  };

  const config = await CollegeConfig.findOne({ isActive: true }).lean();
  if (!config) {
    addItem(
      'ERROR',
      'NO_COLLEGE_CONFIG',
      'No active College Timing configuration found.',
      'CollegeConfig',
      'Configure working days and teaching periods in Master Data.',
      '/college-config'
    );
    return {
      canGenerate: false,
      errors: items,
      warnings: [],
      items,
      summary: { errorCount: 1, warningCount: 0 },
    };
  }

  const { total: weeklySlots, teachingPeriods, slotsByDay, maxContiguousBlock } = getAvailableSlotsForConfig(config);
  if ((config.workingDays || []).length === 0 || teachingPeriods.length === 0) {
    addItem(
      'ERROR',
      'NO_TEACHING_SLOTS',
      'College configuration has no working days or teaching periods.',
      config.name || 'CollegeConfig',
      'Add working days and teaching periods in College Setup.',
      '/college-config'
    );
  }

  const divObjectIds = (divisionIds || []).filter((id) => mongoose.Types.ObjectId.isValid(id));
  if (divObjectIds.length === 0) {
    addItem(
      'ERROR',
      'NO_DIVISIONS_SELECTED',
      'No valid divisions were selected.',
      'Context',
      'Select at least one division in Step 1.',
      '/timetables/weekly/new?step=1'
    );
  }

  const [divisions, batches, subjects, sessions, facultyList, resources, constraints] = await Promise.all([
    Division.find({ _id: { $in: divObjectIds }, isActive: true }).lean(),
    Batch.find({ divisionId: { $in: divObjectIds }, isActive: true }).lean(),
    Subject.find({ divisionId: { $in: divObjectIds }, isActive: true }).lean(),
    TeachingSession.find({ divisionId: { $in: divObjectIds } }).lean(),
    Faculty.find({ isActive: true }).lean(),
    Resource.find({ isActive: true }).lean(),
    Constraint.find({ status: 'ACTIVE', enabled: true }).lean(),
  ]);

  const facultyIds = facultyList.map((f) => f._id);
  const [availabilities, leaves, externalTimetables] = await Promise.all([
    FacultyAvailability.find({ facultyId: { $in: facultyIds } }).lean(),
    FacultyLeave.find({ facultyId: { $in: facultyIds }, status: 'APPROVED' }).lean(),
    semesterId
      ? Timetable.find({
          $or: [
            { status: 'PUBLISHED', 'academicContext.semesterId': semesterId },
            { status: 'EXTERNAL_FIXED', 'academicContext.semesterId': semesterId },
            { isFixed: true, 'academicContext.semesterId': semesterId },
          ],
        })
          .select('entries status isFixed academicContext')
          .lean()
      : Promise.resolve([]),
  ]);

  if (sessions.length === 0) {
    addItem(
      'ERROR',
      'NO_SESSIONS',
      'No teaching sessions exist for the selected divisions.',
      'TeachingSession',
      'Create subjects with weekly periods in Master Data.',
      '/subjects'
    );
  }

  // Index fixed occupancy (from other published timetables or any EXTERNAL_FIXED timetable)
  const targetDivSet = new Set(divObjectIds.map(String));
  const fixedFacSlots = new Map(); // facId -> Set("day-pid")
  const fixedDivSlots = new Map(); // divId -> Set("day-pid")
  const fixedResSlots = new Map(); // resId -> Set("day-pid")

  for (const tt of externalTimetables) {
    const isFixed = Boolean(tt.isFixed) || tt.status === 'EXTERNAL_FIXED';
    for (const entry of tt.entries || []) {
      const entryDiv = entry.divisionId ? String(entry.divisionId) : '';
      if (!isFixed && targetDivSet.has(entryDiv)) continue;
      for (const pid of entry.periodIds || []) {
        const dp = `${entry.day}-${pid}`;
        if (entry.facultyId) {
          const fk = String(entry.facultyId);
          if (!fixedFacSlots.has(fk)) fixedFacSlots.set(fk, new Set());
          fixedFacSlots.get(fk).add(dp);
        }
        if (entry.resourceId) {
          const rk = String(entry.resourceId);
          if (!fixedResSlots.has(rk)) fixedResSlots.set(rk, new Set());
          fixedResSlots.get(rk).add(dp);
        }
        if (entryDiv && (!entry.batchIds || entry.batchIds.length === 0)) {
          if (!fixedDivSlots.has(entryDiv)) fixedDivSlots.set(entryDiv, new Set());
          fixedDivSlots.get(entryDiv).add(dp);
        }
      }
    }
  }

  // 1. Division capacity vs required periods (including fixed division occupancy)
  for (const div of divisions) {
    const divId = String(div._id);
    const divSessions = sessions.filter((s) => String(s.divisionId) === divId);
    const divWidePeriods = divSessions
      .filter((s) => !s.batchId)
      .reduce((sum, s) => sum + (s.durationPeriods || 1), 0);
    const batchTotals = new Map();
    for (const s of divSessions) {
      if (s.batchId) {
        const bid = String(s.batchId);
        batchTotals.set(bid, (batchTotals.get(bid) || 0) + (s.durationPeriods || 1));
      }
    }
    const maxBatchPeriods = batchTotals.size > 0 ? Math.max(...batchTotals.values()) : 0;
    const requiredPeriods = divWidePeriods + maxBatchPeriods;
    const fixedBlocked = fixedDivSlots.get(divId)?.size || 0;
    const freeSlots = Math.max(0, weeklySlots - fixedBlocked);

    if (requiredPeriods > freeSlots) {
      addItem(
        'ERROR',
        'DIVISION_CAPACITY_EXCEEDED',
        `Division ${div.name} requires ${requiredPeriods} effective periods, but only ${freeSlots} free slots are available (${weeklySlots} total - ${fixedBlocked} fixed).`,
        div.name,
        'Add Saturday/more teaching periods or reduce weekly subject load.',
        '/college-config'
      );
    } else if (freeSlots > 0 && requiredPeriods / freeSlots > 0.9) {
      addItem(
        'WARNING',
        'DIVISION_HIGH_UTILIZATION',
        `Division ${div.name} uses ${requiredPeriods}/${freeSlots} available slots (${Math.round((requiredPeriods / freeSlots) * 100)}%).`,
        div.name,
        'Consider keeping spare slots for flexibility.',
        '/college-config'
      );
    }
  }

  // 2. Subjects without eligible faculty & practicals without batches
  const batchesByDiv = new Map();
  for (const b of batches) {
    const did = String(b.divisionId);
    batchesByDiv.set(did, (batchesByDiv.get(did) || 0) + 1);
  }

  for (const sub of subjects) {
    if (!sub.eligibleFacultyIds || sub.eligibleFacultyIds.length === 0) {
      addItem(
        'ERROR',
        'NO_ELIGIBLE_FACULTY',
        `Subject ${sub.name} (${sub.code}) has no eligible faculty assigned.`,
        `${sub.name} (${sub.code})`,
        'Assign at least one eligible faculty member to this subject.',
        '/subjects'
      );
    }
    if (sub.type === 'PRACTICAL' && (batchesByDiv.get(String(sub.divisionId)) || 0) === 0) {
      addItem(
        'WARNING',
        'MISSING_BATCHES_FOR_PRACTICAL',
        `Practical subject ${sub.name} (${sub.code}) belongs to a division with no batches configured.`,
        `${sub.name} (${sub.code})`,
        'Add lab batches under Academic Hierarchy so parallel labs can be scheduled.',
        '/academic-hierarchy'
      );
    }
  }

  // 3. Resource compatibility per session
  const subjectById = new Map(subjects.map((s) => [String(s._id), s]));
  for (const sess of sessions) {
    const sub = subjectById.get(String(sess.subjectId));
    const label = sub ? `${sub.name} (Session ${sess.sessionIndex})` : `Session ${sess.id || sess._id}`;

    if (!sess.eligibleFacultyIds || sess.eligibleFacultyIds.length === 0) {
      addItem(
        'ERROR',
        'SESSION_NO_FACULTY',
        `${label} has no eligible faculty.`,
        label,
        'Assign eligible faculty to this subject.',
        '/subjects'
      );
    }

    const reqEquip = new Set((sess.requiredEquipmentIds || []).map(String));
    const compatible = resources.filter((r) => {
      if (sess.requiredResourceTypeId && String(r.resourceTypeId) !== String(sess.requiredResourceTypeId)) return false;
      if (sess.laboratoryMandatory && r.resourceCategory !== 'LAB') return false;
      if (sess.minimumCapacity && r.capacity < sess.minimumCapacity) return false;
      if (sess.minimumWorkstations > 0 && (r.workstations || 0) < sess.minimumWorkstations) return false;
      if ((sess.requiredSimultaneousBatches || 1) > (r.maxSimultaneousBatches || 1)) return false;
      if (reqEquip.size > 0) {
        const has = new Set((r.equipmentIds || []).map(String));
        for (const eq of reqEquip) {
          if (!has.has(eq)) return false;
        }
      }
      return true;
    });

    if (compatible.length === 0) {
      addItem(
        'ERROR',
        'NO_COMPATIBLE_RESOURCE',
        `${label} has no compatible room or lab matching capacity/workstations/equipment requirements.`,
        label,
        'Add a matching room/lab or relax capacity/equipment requirements.',
        '/resources'
      );
    }

    const dur = sess.durationPeriods || 1;
    if (teachingPeriods.length > 0 && dur > maxContiguousBlock) {
      addItem(
        'ERROR',
        'NO_VALID_TIME_BLOCK',
        `${label} requires ${dur} contiguous period(s), but the largest unbroken period block in CollegeConfig is ${maxContiguousBlock}.`,
        label,
        'Adjust break placement or period duration in College Setup.',
        '/college-config'
      );
    }

    if (compatible.length > 0 && slotsByDay.size > 0) {
      const hasAnyFreeResourceSlot = compatible.some((r) => {
        const occupied = fixedResSlots.get(String(r._id)) || new Set();
        for (const [day, dayPeriods] of slotsByDay.entries()) {
          const freeInDay = dayPeriods.filter((p) => !occupied.has(`${day}-${p.id}`));
          if (freeInDay.length >= dur) return true;
        }
        return false;
      });
      if (!hasAnyFreeResourceSlot) {
        addItem(
          'ERROR',
          'NO_FREE_RESOURCE_SLOT',
          `${label} has compatible resources, but all are fully blocked by fixed/published timetables.`,
          label,
          'Free slots in an existing timetable or add another compatible room/lab.',
          '/resources'
        );
      }
    }
  }

  // 4. Faculty required hours vs maxHoursPerWeek, availability, leaves, and fixed occupancy
  const availByFac = new Map(availabilities.map((a) => [String(a.facultyId), a]));
  const leavesByFac = new Map();
  for (const l of leaves) {
    const fid = String(l.facultyId);
    if (!leavesByFac.has(fid)) leavesByFac.set(fid, []);
    leavesByFac.get(fid).push(l);
  }
  const facById = new Map(facultyList.map((f) => [String(f._id), f]));
  const dedicatedFacPeriods = new Map();

  for (const sess of sessions) {
    if (sess.eligibleFacultyIds && sess.eligibleFacultyIds.length === 1) {
      const fid = String(sess.eligibleFacultyIds[0]);
      dedicatedFacPeriods.set(fid, (dedicatedFacPeriods.get(fid) || 0) + (sess.durationPeriods || 1));
    }
  }

  const periodIdxById = new Map(teachingPeriods.map((p, idx) => [p.id, idx]));
  const computeFreeSlotsForFaculty = (fid) => {
    const fac = facById.get(fid);
    const av = availByFac.get(fid);
    const facLeaves = leavesByFac.get(fid) || [];
    const fullLeaveDays = new Set(
      facLeaves.filter((l) => l.type === 'FULL_DAY').map((l) => getWeekdayFromDate(l.date))
    );
    const partialLeavesByDay = new Map();
    for (const l of facLeaves.filter((lv) => lv.type !== 'FULL_DAY')) {
      const wday = getWeekdayFromDate(l.date);
      const sIdx = periodIdxById.get(l.fromPeriod) ?? 0;
      const eIdx = periodIdxById.get(l.toPeriod) ?? teachingPeriods.length - 1;
      if (!partialLeavesByDay.has(wday)) partialLeavesByDay.set(wday, []);
      partialLeavesByDay.get(wday).push([Math.min(sIdx, eIdx), Math.max(sIdx, eIdx)]);
    }
    const mandatoryBreaks = new Set(fac?.mandatoryBreakPeriods || []);
    const fixedOccupied = fixedFacSlots.get(fid) || new Set();

    let freeAvailable = 0;
    const sched = av?.schedule || [];
    for (const [day, dayPeriods] of slotsByDay.entries()) {
      if (fullLeaveDays.has(day)) continue;
      const dayAvailObj = sched.find((s) => s.day === day);
      if (sched.length > 0 && !dayAvailObj) continue;
      const allowedPids = dayAvailObj
        ? new Set(dayAvailObj.availablePeriods || [])
        : new Set(dayPeriods.map((p) => p.id));
      const pRanges = partialLeavesByDay.get(day) || [];

      for (const p of dayPeriods) {
        if (!allowedPids.has(p.id)) continue;
        if (mandatoryBreaks.has(p.id)) continue;
        if (fixedOccupied.has(`${day}-${p.id}`)) continue;
        const pIdx = periodIdxById.get(p.id);
        if (pIdx !== undefined && pRanges.some(([lo, hi]) => pIdx >= lo && pIdx <= hi)) continue;
        freeAvailable += 1;
      }
    }
    return { freeAvailable, facLeaves };
  };

  for (const sess of sessions) {
    if (!sess.eligibleFacultyIds || sess.eligibleFacultyIds.length === 0) continue;
    const dur = sess.durationPeriods || 1;
    const maxFree = Math.max(
      ...sess.eligibleFacultyIds.map((fid) => computeFreeSlotsForFaculty(String(fid)).freeAvailable)
    );
    if (maxFree < dur) {
      const sub = subjectById.get(String(sess.subjectId));
      const label = sub ? `${sub.name} (Session ${sess.sessionIndex})` : `Session ${sess.id || sess._id}`;
      addItem(
        'ERROR',
        'NO_ELIGIBLE_FACULTY_AVAILABLE',
        `None of the eligible faculty for ${label} have ${dur} free slot(s) after availability, leaves, and fixed/published timetables.`,
        label,
        'Expand faculty availability or assign additional eligible faculty.',
        '/faculty/availability'
      );
    }
  }

  const avgPeriodMins =
    teachingPeriods.length > 0
      ? teachingPeriods.reduce((s, p) => s + (p.durationMinutes || 60), 0) / teachingPeriods.length
      : 60;

  for (const [fid, reqPeriods] of dedicatedFacPeriods.entries()) {
    const fac = facById.get(fid);
    if (!fac) continue;

    const { freeAvailable, facLeaves } = computeFreeSlotsForFaculty(fid);
    const fixedPeriodCount = fixedFacSlots.get(fid)?.size || 0;

    if (freeAvailable < reqPeriods) {
      addItem(
        'ERROR',
        'FACULTY_AVAILABILITY_INSUFFICIENT',
        `Faculty ${fac.name} requires ${reqPeriods} periods but only has ${freeAvailable} free available slots (after leaves, breaks, and fixed/published timetables).`,
        fac.name,
        `Expand availability for ${fac.name} or add co-faculty to subjects.`,
        '/faculty/availability'
      );
    }

    const totalWeeklyHours = ((reqPeriods + fixedPeriodCount) * avgPeriodMins) / 60;
    if (fac.maxHoursPerWeek && totalWeeklyHours > fac.maxHoursPerWeek + 1e-6) {
      addItem(
        'ERROR',
        'FACULTY_WEEKLY_HOURS_EXCEEDED',
        `Faculty ${fac.name} requires ~${totalWeeklyHours.toFixed(1)}h/week (including ${fixedPeriodCount} fixed period(s)), exceeding maxHoursPerWeek (${fac.maxHoursPerWeek}h).`,
        fac.name,
        `Increase maxHoursPerWeek for ${fac.name} or assign another eligible faculty.`,
        '/faculty'
      );
    }

    if (facLeaves.length > 0) {
      addItem(
        'WARNING',
        'FACULTY_LEAVE_ACTIVE',
        `Faculty ${fac.name} has ${facLeaves.length} approved leave entry(ies) reducing available slots.`,
        fac.name,
        'Review faculty leave dates if scheduling becomes tight.',
        '/faculty/availability'
      );
    }
  }

  // 5. Active constraints support & conflicts
  for (const c of constraints) {
    if (!isSolverSupported(c.code, c.type)) {
      addItem(
        'ERROR',
        'UNSUPPORTED_CONSTRAINT',
        `Active constraint '${c.name || c.code}' (${c.code}/${c.type}) is not supported by the solver.`,
        c.name || c.code,
        'Disable or archive this unsupported constraint.',
        '/constraints'
      );
    }
  }

  const conflictAnalysis = constraintConflictAnalyzer.analyze(constraints);
  if (conflictAnalysis.hasConflicts) {
    for (const msg of conflictAnalysis.conflicts) {
      addItem(
        'WARNING',
        'CONSTRAINT_CONFLICT',
        msg,
        'Constraints',
        'Review conflicting constraints in Constraint Manager.',
        '/constraints'
      );
    }
  }

  const errors = items.filter((i) => i.severity === 'ERROR');
  const warnings = items.filter((i) => i.severity === 'WARNING');

  return {
    canGenerate: errors.length === 0,
    errors,
    warnings,
    items,
    summary: {
      errorCount: errors.length,
      warningCount: warnings.length,
      sessionCount: sessions.length,
      divisionCount: divisions.length,
      weeklySlots,
    },
  };
}

module.exports = {
  getContextSummary,
  runPrecheck,
};
