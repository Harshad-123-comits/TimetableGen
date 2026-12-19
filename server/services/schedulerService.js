const mongoose = require('mongoose');
const { Faculty, FacultyAvailability, FacultyLeave } = require('../models/Faculty');
const { Division, Batch } = require('../models/AcademicHierarchy');
const Resource = require('../models/Resource');
const { TeachingSession } = require('../models/Subject');
const Constraint = require('../models/Constraint');
const Timetable = require('../models/Timetable');
const { formatDateInTimeZone } = require('../utils/timezone');

/**
 * Normalizes all database entities into a deterministic JSON structure
 * suitable for the Python OR-Tools solver.
 */
async function buildSchedulerInput(academicContext, options = {}) {
  const { semesterId, divisionIds = [], timeLimitSeconds, numWorkers, randomSeed } = academicContext;
  const {
    configurationSnapshot,
    excludeTimetableId,
    lockedAssignments,
    previousAssignments,
    minimizeChanges,
    extraConstraints,
  } = options;

  // 1. Configuration (prefer snapshot when validating/editing existing timetable)
  let configDoc = null;
  let configuration;
  if (configurationSnapshot && configurationSnapshot.periods) {
    configuration = configurationSnapshot;
  } else {
    configDoc = await mongoose.model('CollegeConfig').findOne({ isActive: true }).lean();
    if (!configDoc) throw new Error('No active CollegeConfig found.');
    configuration = {
      days: configDoc.workingDays || [],
      periods: (configDoc.periods || [])
        .filter((p) => p.enabled !== false && p.type === 'TEACHING')
        .map((p) => ({
          id: p.id || (p._id ? p._id.toString() : p.name),
          name: p.name,
          startTime: p.startTime,
          endTime: p.endTime,
          durationMinutes: p.durationMinutes,
        })),
      breaks: (configDoc.breaks || []).map((b) => ({
        id: b.id || (b._id ? b._id.toString() : b.name),
        name: b.name,
        startTime: b.startTime,
        endTime: b.endTime,
      })),
      daySchedules: (configDoc.daySchedules || []).map((ds) => ({
        day: ds.day,
        endTime: ds.endTime,
        enabledPeriodIds: ds.enabledPeriodIds || [],
      })),
    };
  }

  // 2. Faculty + Maps for availability & leaves
  const facultyList = await Faculty.find({ isActive: true }).lean();
  const facultyIds = facultyList.map((f) => f._id);

  const [availabilityList, leavesList] = await Promise.all([
    FacultyAvailability.find({ facultyId: { $in: facultyIds } }).lean(),
    FacultyLeave.find({ facultyId: { $in: facultyIds }, status: 'APPROVED' }).lean(),
  ]);

  const availMap = new Map();
  for (const a of availabilityList) {
    availMap.set(a.facultyId.toString(), a.schedule || []);
  }
  const leavesMap = new Map();
  for (const l of leavesList) {
    const fid = l.facultyId.toString();
    if (!leavesMap.has(fid)) leavesMap.set(fid, []);
    leavesMap.get(fid).push({
      date: formatDateInTimeZone(l.date),
      type: l.type,
      fromPeriod: l.fromPeriod || '',
      toPeriod: l.toPeriod || '',
    });
  }

  const normalizedFaculty = facultyList.map((f) => {
    const fid = f._id.toString();
    return {
      id: fid,
      name: f.name,
      departmentId: f.departmentId.toString(),
      maxHoursPerDay: f.maxHoursPerDay,
      maxHoursPerWeek: f.maxHoursPerWeek,
      maxConsecutivePeriods: f.maxConsecutivePeriods,
      requiresBreak: f.requiresBreak,
      minBreaksPerDay: f.minBreaksPerDay,
      minBreakDurationMinutes: f.minBreakDurationMinutes,
      preferredBreakPeriods: f.preferredBreakPeriods || [],
      mandatoryBreakPeriods: f.mandatoryBreakPeriods || [],
      preferredTeachingPeriods: f.preferredTeachingPeriods || [],
      availability: availMap.get(fid) || [],
      leaves: leavesMap.get(fid) || [],
    };
  });

  // 3. Academic Structure
  const divIdStrings = (divisionIds || []).map((d) => d.toString());
  const [divisions, batches, resources, sessions, constraints] = await Promise.all([
    Division.find({ _id: { $in: divisionIds }, isActive: true }).lean(),
    Batch.find({ divisionId: { $in: divisionIds }, isActive: true }).lean(),
    Resource.find({ isActive: true }).lean(),
    TeachingSession.find({ divisionId: { $in: divisionIds } }).lean(),
    Constraint.find({ status: 'ACTIVE', enabled: true }).lean(),
  ]);

  const normalizedResources = resources.map((r) => ({
    id: r._id.toString(),
    name: r.name,
    resourceTypeId: r.resourceTypeId.toString(),
    resourceCategory: r.resourceCategory,
    capacity: r.capacity,
    availability: (r.availability || []).map((a) => ({
      day: a.day,
      availablePeriods: a.availablePeriods || (a.periodIds || []).map((p) => p.toString()),
    })),
    equipmentIds: (r.equipmentIds || []).map((e) => e.toString()),
    workstations: r.workstations || 0,
    maxSimultaneousBatches: r.maxSimultaneousBatches || 1,
  }));

  const normalizedSessions = sessions.map((s) => ({
    id: s._id.toString(),
    subjectId: s.subjectId.toString(),
    divisionId: s.divisionId.toString(),
    batchId: s.batchId ? s.batchId.toString() : null,
    sessionIndex: s.sessionIndex,
    type: s.type,
    durationPeriods: s.durationPeriods,
    eligibleFacultyIds: (s.eligibleFacultyIds || []).map((f) => f.toString()),
    resourceRequirement: {
      resourceTypeId: s.requiredResourceTypeId ? s.requiredResourceTypeId.toString() : null,
      minimumCapacity: s.minimumCapacity || 0,
      requiredEquipmentIds: (s.requiredEquipmentIds || []).map((e) => e.toString()),
      laboratoryMandatory: s.laboratoryMandatory || false,
      preferredResourceId: s.preferredResourceId ? s.preferredResourceId.toString() : null,
      minimumWorkstations: s.minimumWorkstations || 0,
      requiredSimultaneousBatches: s.requiredSimultaneousBatches || 1,
    },
  }));

  const normalizedConstraints = [
    ...constraints.map((c) => ({
      id: c._id.toString(),
      code: c.code,
      type: c.type,
      scope: c.scope,
      target: c.target || {},
      parameters: c.parameters || {},
      priority: c.priority || 1,
      weight: c.weight || 1,
    })),
    ...(Array.isArray(extraConstraints)
      ? extraConstraints.map((c, idx) => ({
          id: c.id || (c._id ? c._id.toString() : `extra-${idx}`),
          code: c.code,
          type: c.type,
          scope: c.scope,
          target: c.target || {},
          parameters: c.parameters || {},
          priority: c.priority || 1,
          weight: c.weight || 1,
        }))
      : []),
  ];

  // 4. Fixed occupancy from existing PUBLISHED and EXTERNAL_FIXED timetables
  const fixedOccupancy = [];
  if (semesterId) {
    const pubQuery = {
      $or: [
        { status: 'PUBLISHED', 'academicContext.semesterId': semesterId },
        { status: 'EXTERNAL_FIXED', 'academicContext.semesterId': semesterId },
        { isFixed: true, 'academicContext.semesterId': semesterId },
        { status: 'EXTERNAL_FIXED', 'academicContext.semesterId': { $exists: false } },
        { isFixed: true, 'academicContext.semesterId': { $exists: false } },
      ],
    };
    if (excludeTimetableId) {
      pubQuery._id = { $ne: excludeTimetableId };
    }
    const publishedOthers = await Timetable.find(pubQuery).select('entries academicContext status isFixed').lean();
    const targetDivSet = new Set(divIdStrings);
    for (const tt of publishedOthers) {
      const isExternalFixed = Boolean(tt.isFixed) || tt.status === 'EXTERNAL_FIXED';
      for (const entry of tt.entries || []) {
        const entryDiv = entry.divisionId ? entry.divisionId.toString() : '';
        if (isExternalFixed || !targetDivSet.has(entryDiv)) {
          fixedOccupancy.push({
            facultyId: entry.facultyId ? entry.facultyId.toString() : null,
            resourceId: entry.resourceId ? entry.resourceId.toString() : null,
            divisionId: entryDiv || null,
            batchIds: (entry.batchIds || []).map((b) => b.toString()),
            day: entry.day,
            periodIds: entry.periodIds || [],
          });
        }
      }
    }
  }

  return {
    configurationVersion: configDoc?._id ? configDoc._id.toString() : undefined,
    configuration,
    faculty: normalizedFaculty,
    divisions: divisions.map((d) => ({ id: d._id.toString(), name: d.name })),
    batches: batches.map((b) => ({
      id: b._id.toString(),
      name: b.name,
      divisionId: b.divisionId.toString(),
    })),
    sessions: normalizedSessions,
    resources: normalizedResources,
    constraints: normalizedConstraints,
    fixedOccupancy,
    ...(Array.isArray(lockedAssignments) && lockedAssignments.length > 0 ? { lockedAssignments } : {}),
    ...(Array.isArray(previousAssignments) && previousAssignments.length > 0 ? { previousAssignments } : {}),
    ...(minimizeChanges ? { minimizeChanges: true } : {}),
    ...(timeLimitSeconds ? { timeLimitSeconds: Number(timeLimitSeconds) } : {}),
    ...(numWorkers ? { numWorkers: Number(numWorkers) } : {}),
    ...(randomSeed !== undefined ? { randomSeed: Number(randomSeed) } : {}),
  };
}

module.exports = {
  buildSchedulerInput,
};
