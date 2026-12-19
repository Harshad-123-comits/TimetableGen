const { getWeekdayFromDate } = require('../utils/timezone');

const timeToMinutes = (timeStr) => {
  if (!timeStr || typeof timeStr !== 'string' || !timeStr.includes(':')) return 0;
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
};

const gapCrossesBreak = (currEnd, nextStart, breaks) => {
  if (currEnd >= nextStart) return false;
  return breaks.some((b) => b.startMins < nextStart && b.endMins > currEnd);
};

const makeError = (message, code = 'VALIDATION_ERROR') => {
  const err = new Error(message);
  err.code = code;
  return err;
};

const getConsecutiveRuns = (allPeriods, breaks) => {
  if (allPeriods.length === 0) return [];
  const runs = [[0]];
  for (let i = 0; i < allPeriods.length - 1; i++) {
    const currEnd = timeToMinutes(allPeriods[i].endTime);
    const nextStart = timeToMinutes(allPeriods[i + 1].startTime);
    if (gapCrossesBreak(currEnd, nextStart, breaks) || allPeriods[i].endTime !== allPeriods[i + 1].startTime) {
      runs.push([i + 1]);
    } else {
      runs[runs.length - 1].push(i + 1);
    }
  }
  return runs;
};

const matchingFacultyIds = (constraint, facultyList) => {
  if (constraint.scope === 'COLLEGE') return facultyList.map((f) => f.id);
  if (constraint.scope === 'DEPARTMENT') {
    const deptId = constraint.target?.departmentId?.toString();
    return facultyList.filter((f) => f.departmentId?.toString() === deptId).map((f) => f.id);
  }
  if (constraint.scope === 'FACULTY') {
    const fid = constraint.target?.facultyId?.toString();
    return fid ? [fid] : [];
  }
  return [];
};

/**
 * Full independent Node-side mirror of Python CP-SAT rules.
 * Gates generation persistence, manual drag/drop moves, approval requests, approvals, and publish.
 */
function validateTimetableHardened(timetableJson, schedulerInput, options = {}) {
  const { allowPartialSessions = false } = options;
  if (
    timetableJson.status === 'INFEASIBLE' ||
    timetableJson.status === 'ERROR' ||
    timetableJson.status === 'UNKNOWN'
  ) {
    return true;
  }

  const entries = timetableJson.timetable || [];
  const {
    configuration,
    faculty = [],
    sessions = [],
    resources = [],
    divisions = [],
    constraints = [],
    fixedOccupancy = [],
  } = schedulerInput;

  const allPeriods = [...(configuration.periods || [])].sort(
    (a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime)
  );
  const periodIndexMap = new Map();
  allPeriods.forEach((p, index) => periodIndexMap.set(p.id, { ...p, index }));

  const breaks = (configuration.breaks || []).map((b) => ({
    ...b,
    startMins: timeToMinutes(b.startTime),
    endMins: timeToMinutes(b.endTime),
  }));
  const runs = getConsecutiveRuns(allPeriods, breaks);
  const dayScheduleMap = new Map();
  for (const ds of configuration.daySchedules || []) {
    if (Array.isArray(ds.enabledPeriodIds) && ds.enabledPeriodIds.length > 0) {
      dayScheduleMap.set(ds.day, new Set(ds.enabledPeriodIds));
    }
  }

  const sessionMap = new Map(sessions.map((s) => [s.id.toString(), s]));
  const facultyMap = new Map(faculty.map((f) => [f.id.toString(), f]));
  const resourceMap = new Map(resources.map((r) => [r.id.toString(), r]));

  const facultyPeriodMap = new Map();
  const resourceDivPeriodMap = new Map();
  const resourceBatchCountMap = new Map();
  const resourceWorkstationMap = new Map();
  const divisionWidePeriodMap = new Map();
  const divisionAnyBatchPeriodMap = new Map();
  const batchPeriodMap = new Map();

  // Seed fixed occupancy from external published / EXTERNAL_FIXED timetables
  for (const occ of fixedOccupancy) {
    for (const pid of occ.periodIds || []) {
      const dp = `${occ.day}-${pid}`;
      if (occ.facultyId) {
        facultyPeriodMap.set(`${occ.facultyId}-${dp}`, { external: true });
      }
      if (occ.resourceId) {
        const rKey = `${occ.resourceId}-${dp}`;
        if (!occ.batchIds || occ.batchIds.length === 0) {
          resourceDivPeriodMap.set(rKey, { external: true });
        } else {
          resourceBatchCountMap.set(rKey, (resourceBatchCountMap.get(rKey) || 0) + 1);
        }
      }
      if (occ.divisionId) {
        const dKey = `${occ.divisionId}-${dp}`;
        if (!occ.batchIds || occ.batchIds.length === 0) {
          divisionWidePeriodMap.set(dKey, { external: true });
        } else {
          divisionAnyBatchPeriodMap.set(dKey, true);
          for (const bid of occ.batchIds) {
            batchPeriodMap.set(`${occ.divisionId}-${bid}-${dp}`, { external: true });
          }
        }
      }
    }
  }

  // Accumulators for faculty daily/weekly limits & consecutive periods
  const facDayMinutes = new Map();
  const facDayPeriods = new Map();
  const facWeekMinutes = new Map();
  const facWeekPeriods = new Map();
  const facDayIndices = new Map();
  const divDayIndices = new Map();

  const sessionCounts = {};

  for (const entry of entries) {
    const sessionIdStr = entry.sessionId.toString();
    sessionCounts[sessionIdStr] = (sessionCounts[sessionIdStr] || 0) + 1;

    const session = sessionMap.get(sessionIdStr);
    if (!session) throw makeError(`Unknown session ${entry.sessionId}`, 'UNKNOWN_SESSION');

    // Enrich for persistence
    entry.subjectId = session.subjectId;
    entry.divisionId = session.divisionId;
    entry.batchIds = session.batchId ? [session.batchId] : [];

    const facId = entry.facultyId.toString();
    const resId = entry.resourceId.toString();
    const fac = facultyMap.get(facId);
    if (!fac) throw makeError(`Unknown faculty ${entry.facultyId}`, 'UNKNOWN_FACULTY');

    if (session.eligibleFacultyIds?.length && !session.eligibleFacultyIds.map(String).includes(facId)) {
      throw makeError(`Faculty ${fac.name} is not eligible for session ${session.id}`, 'FACULTY_NOT_ELIGIBLE');
    }

    const res = resourceMap.get(resId);
    if (!res) throw makeError(`Unknown resource ${entry.resourceId}`, 'UNKNOWN_RESOURCE');

    if (!configuration.days.includes(entry.day)) {
      throw makeError(`Invalid day ${entry.day}`, 'INVALID_DAY');
    }

    const allowedDayPeriods = dayScheduleMap.get(entry.day);
    if (allowedDayPeriods) {
      for (const pid of entry.periodIds || []) {
        if (!allowedDayPeriods.has(pid)) {
          throw makeError(`Period ${pid} is disabled on ${entry.day} by daySchedules`, 'DAY_SCHEDULE_PERIOD_DISABLED');
        }
      }
    }

    // 1. Duration, Period Validity, Consecutive & Break Check
    if (!Array.isArray(entry.periodIds) || entry.periodIds.length !== session.durationPeriods) {
      throw makeError(
        `Session ${session.id} expects ${session.durationPeriods} periods but occupied ${entry.periodIds?.length || 0}`,
        'DURATION_MISMATCH'
      );
    }

    const occupiedPeriods = entry.periodIds.map((pid) => {
      const p = periodIndexMap.get(pid);
      if (!p) throw makeError(`Invalid period ID ${pid}`, 'INVALID_PERIOD');
      return p;
    });
    occupiedPeriods.sort((a, b) => a.index - b.index);

    if (occupiedPeriods[0].id !== entry.startPeriodId) {
      throw makeError(
        `Session ${session.id} startPeriodId ${entry.startPeriodId} does not match earliest occupied period ${occupiedPeriods[0].id}`,
        'START_PERIOD_MISMATCH'
      );
    }

    if (occupiedPeriods.length > 1) {
      for (let i = 0; i < occupiedPeriods.length - 1; i++) {
        const curr = occupiedPeriods[i];
        const next = occupiedPeriods[i + 1];
        if (next.index - curr.index !== 1) {
          throw makeError(`Session ${session.id} periods are not consecutive: ${curr.id} and ${next.id}`, 'NON_CONSECUTIVE_PERIODS');
        }
        const currEnd = timeToMinutes(curr.endTime);
        const nextStart = timeToMinutes(next.startTime);
        if (currEnd < nextStart) {
          if (gapCrossesBreak(currEnd, nextStart, breaks)) {
            throw makeError(`The selected ${session.durationPeriods}-period session crosses the configured break.`, 'SESSION_CROSSES_BREAK');
          }
          throw makeError(`Session ${session.id} spans an unscheduled time gap between ${curr.id} and ${next.id}`, 'SESSION_CROSSES_GAP');
        }
      }
    }

    // 2. Faculty Availability, Mandatory Breaks & Leaves
    const facAvail = (fac.availability || []).find((a) => a.day === entry.day);
    if (facAvail && Array.isArray(facAvail.availablePeriods)) {
      for (const pid of entry.periodIds) {
        if (!facAvail.availablePeriods.includes(pid)) {
          throw makeError(`Faculty ${fac.name} is not available on ${entry.day} period ${pid}`, 'FACULTY_UNAVAILABLE');
        }
      }
    } else if ((fac.availability || []).length > 0) {
      throw makeError(`Faculty ${fac.name} is not available on ${entry.day}`, 'FACULTY_UNAVAILABLE');
    }

    if (Array.isArray(fac.mandatoryBreakPeriods)) {
      for (const pid of entry.periodIds) {
        if (fac.mandatoryBreakPeriods.includes(pid)) {
          throw makeError(`Faculty ${fac.name} has a mandatory break during period ${pid}`, 'FACULTY_MANDATORY_BREAK');
        }
      }
    }

    for (const leave of fac.leaves || []) {
      if (getWeekdayFromDate(leave.date) === entry.day) {
        if (!leave.fromPeriod && !leave.toPeriod) {
          throw makeError(`Faculty ${fac.name} is on full-day leave on ${entry.day}`, 'FACULTY_ON_LEAVE');
        }
        const lStart = periodIndexMap.get(leave.fromPeriod)?.index ?? 0;
        const lEnd = periodIndexMap.get(leave.toPeriod)?.index ?? allPeriods.length - 1;
        const minL = Math.min(lStart, lEnd);
        const maxL = Math.max(lStart, lEnd);
        const minS = occupiedPeriods[0].index;
        const maxS = occupiedPeriods[occupiedPeriods.length - 1].index;
        if (Math.max(minL, minS) <= Math.min(maxL, maxS)) {
          throw makeError(`Faculty ${fac.name} is on partial leave on ${entry.day}`, 'FACULTY_ON_LEAVE');
        }
      }
    }

    // 3. Full Resource Compatibility & Resource Availability
    const req = session.resourceRequirement || {};
    if (req.resourceTypeId && res.resourceTypeId?.toString() !== req.resourceTypeId.toString()) {
      throw makeError(`Resource ${res.name} does not match required resourceTypeId`, 'RESOURCE_TYPE_MISMATCH');
    }
    if (req.laboratoryMandatory && res.resourceCategory !== 'LAB') {
      throw makeError(`Session ${session.id} requires a LAB resource`, 'LAB_MANDATORY');
    }
    if (req.minimumCapacity && res.capacity < req.minimumCapacity) {
      throw makeError(
        `Resource ${res.name} capacity (${res.capacity}) is less than required (${req.minimumCapacity})`,
        'CAPACITY_EXCEEDED'
      );
    }
    if (req.minimumWorkstations > 0 && (res.workstations || 0) < req.minimumWorkstations) {
      throw makeError(
        `Resource ${res.name} workstations (${res.workstations || 0}) is less than required (${req.minimumWorkstations})`,
        'WORKSTATIONS_INSUFFICIENT'
      );
    }
    if (req.requiredSimultaneousBatches > (res.maxSimultaneousBatches || 1)) {
      throw makeError(`Resource ${res.name} cannot accommodate simultaneous batches`, 'SIMULTANEOUS_BATCHES_UNSUPPORTED');
    }
    if (Array.isArray(req.requiredEquipmentIds) && req.requiredEquipmentIds.length > 0) {
      const resEquip = new Set((res.equipmentIds || []).map((e) => e.toString()));
      for (const eqId of req.requiredEquipmentIds) {
        if (!resEquip.has(eqId.toString())) {
          throw makeError(`Resource ${res.name} is missing required equipment ${eqId}`, 'EQUIPMENT_MISSING');
        }
      }
    }
    if (Array.isArray(res.availability) && res.availability.length > 0) {
      const rAvail = res.availability.find((a) => a.day === entry.day);
      const allowedPids = rAvail?.availablePeriods || rAvail?.periodIds || [];
      if (!rAvail || !entry.periodIds.every((pid) => allowedPids.includes(pid))) {
        throw makeError(`Resource ${res.name} is unavailable on ${entry.day}`, 'RESOURCE_UNAVAILABLE');
      }
    }

    // Accumulate workload stats
    const entryMins = occupiedPeriods.reduce((acc, p) => acc + (p.durationMinutes || 60), 0);
    const facDayKey = `${facId}-${entry.day}`;
    facDayMinutes.set(facDayKey, (facDayMinutes.get(facDayKey) || 0) + entryMins);
    facDayPeriods.set(facDayKey, (facDayPeriods.get(facDayKey) || 0) + occupiedPeriods.length);
    facWeekMinutes.set(facId, (facWeekMinutes.get(facId) || 0) + entryMins);
    facWeekPeriods.set(facId, (facWeekPeriods.get(facId) || 0) + occupiedPeriods.length);

    if (!facDayIndices.has(facDayKey)) facDayIndices.set(facDayKey, new Set());
    occupiedPeriods.forEach((p) => facDayIndices.get(facDayKey).add(p.index));

    const divDayKey = `${session.divisionId}-${entry.day}`;
    if (!divDayIndices.has(divDayKey)) divDayIndices.set(divDayKey, new Set());
    occupiedPeriods.forEach((p) => divDayIndices.get(divDayKey).add(p.index));

    // 4. Collisions (Faculty, Resource w/ maxSimultaneousBatches, Division vs Batch)
    const isBatch = Boolean(session.batchId);
    const wsNeeded = req.minimumWorkstations || 0;
    const maxBatches = Math.max(1, res.maxSimultaneousBatches || 1);

    for (const periodId of entry.periodIds) {
      const dayPeriod = `${entry.day}-${periodId}`;

      const facKey = `${facId}-${dayPeriod}`;
      if (facultyPeriodMap.has(facKey)) {
        throw makeError(`Faculty collision: ${fac.name} is already teaching during ${dayPeriod}`, 'FACULTY_CONFLICT');
      }
      facultyPeriodMap.set(facKey, entry);

      const roomKey = `${resId}-${dayPeriod}`;
      if (!isBatch) {
        if (resourceDivPeriodMap.has(roomKey) || (resourceBatchCountMap.get(roomKey) || 0) > 0) {
          throw makeError(`Resource collision: ${res.name} is occupied during ${dayPeriod}`, 'RESOURCE_CONFLICT');
        }
        resourceDivPeriodMap.set(roomKey, entry);
      } else {
        const nextCount = (resourceBatchCountMap.get(roomKey) || 0) + 1;
        if (resourceDivPeriodMap.has(roomKey) || nextCount > maxBatches) {
          throw makeError(`Resource collision: ${res.name} exceeded simultaneous batch capacity (${maxBatches}) during ${dayPeriod}`, 'RESOURCE_CONFLICT');
        }
        resourceBatchCountMap.set(roomKey, nextCount);
        if (res.workstations > 0 && wsNeeded > 0) {
          const nextWs = (resourceWorkstationMap.get(roomKey) || 0) + wsNeeded;
          if (nextWs > res.workstations) {
            throw makeError(`Resource ${res.name} workstation limit (${res.workstations}) exceeded during ${dayPeriod}`, 'WORKSTATIONS_EXCEEDED');
          }
          resourceWorkstationMap.set(roomKey, nextWs);
        }
      }

      const divKey = `${session.divisionId}-${dayPeriod}`;
      if (!isBatch) {
        if (divisionWidePeriodMap.has(divKey) || divisionAnyBatchPeriodMap.has(divKey)) {
          throw makeError(`Division collision: Division has multiple sessions during ${dayPeriod}`, 'DIVISION_CONFLICT');
        }
        divisionWidePeriodMap.set(divKey, entry);
      } else {
        if (divisionWidePeriodMap.has(divKey)) {
          throw makeError(`Division collision: Batch collides with division-wide lecture during ${dayPeriod}`, 'DIVISION_CONFLICT');
        }
        divisionAnyBatchPeriodMap.set(divKey, true);
        const bKey = `${session.divisionId}-${session.batchId}-${dayPeriod}`;
        if (batchPeriodMap.has(bKey)) {
          throw makeError(`Batch collision: Batch has multiple sessions during ${dayPeriod}`, 'BATCH_CONFLICT');
        }
        batchPeriodMap.set(bKey, entry);
      }
    }
  }

  // 5. Exactly once (unless partial import mode for external fixed occupancy)
  if (!allowPartialSessions) {
    for (const s of sessions) {
      if (sessionCounts[s.id.toString()] !== 1) {
        throw makeError(
          `Session ${s.id} is scheduled ${sessionCounts[s.id.toString()] || 0} times instead of exactly once.`,
          'SESSION_EXACTLY_ONCE'
        );
      }
    }
  } else {
    for (const [sid, count] of Object.entries(sessionCounts)) {
      if (count > 1) {
        throw makeError(`Session ${sid} is scheduled ${count} times instead of at most once.`, 'SESSION_EXACTLY_ONCE');
      }
    }
  }

  // 6. Faculty workload, consecutive limits, and break requirements
  const configuredBreakDurations = breaks.map((b) => b.endMins - b.startMins);

  for (const fac of faculty) {
    const fid = fac.id.toString();
    if (fac.maxHoursPerDay !== undefined && fac.maxHoursPerDay !== null) {
      for (const day of configuration.days) {
        const mins = facDayMinutes.get(`${fid}-${day}`) || 0;
        if (mins > fac.maxHoursPerDay * 60 + 1e-6) {
          throw makeError(`Faculty ${fac.name} exceeds maxHoursPerDay (${fac.maxHoursPerDay}h) on ${day}`, 'MAX_DAILY_HOURS_EXCEEDED');
        }
      }
    }
    if (fac.maxHoursPerWeek !== undefined && fac.maxHoursPerWeek !== null) {
      const mins = facWeekMinutes.get(fid) || 0;
      if (mins > fac.maxHoursPerWeek * 60 + 1e-6) {
        throw makeError(`Faculty ${fac.name} exceeds maxHoursPerWeek (${fac.maxHoursPerWeek}h)`, 'MAX_WEEKLY_HOURS_EXCEEDED');
      }
    }
    if (fac.maxConsecutivePeriods) {
      const k = fac.maxConsecutivePeriods;
      for (const day of configuration.days) {
        const idxSet = facDayIndices.get(`${fid}-${day}`) || new Set();
        for (const run of runs) {
          for (let i = 0; i <= run.length - (k + 1); i++) {
            const win = run.slice(i, i + k + 1);
            if (win.every((idx) => idxSet.has(idx))) {
              throw makeError(`Faculty ${fac.name} exceeds maxConsecutivePeriods (${k}) on ${day}`, 'MAX_CONSECUTIVE_EXCEEDED');
            }
          }
        }
      }
    }
    const reqBreaks = Math.max(fac.requiresBreak ? 1 : 0, fac.minBreaksPerDay || 0);
    if (reqBreaks > 0) {
      const minBrkMins = fac.minBreakDurationMinutes || 0;
      const cfgBreaks = configuredBreakDurations.filter((d) => d >= minBrkMins).length;
      const remaining = Math.max(0, reqBreaks - cfgBreaks);
      if (remaining > 0) {
        const eligibleIndices = allPeriods
          .map((p, idx) => ((p.durationMinutes || 0) >= minBrkMins ? idx : -1))
          .filter((idx) => idx !== -1);
        for (const day of configuration.days) {
          const idxSet = facDayIndices.get(`${fid}-${day}`) || new Set();
          const freeCount = eligibleIndices.filter((idx) => !idxSet.has(idx)).length;
          if (freeCount < remaining) {
            throw makeError(`Faculty ${fac.name} does not have ${reqBreaks} break(s) on ${day}`, 'FACULTY_BREAK_VIOLATION');
          }
        }
      }
    }
  }

  // 7. Explicit HARD constraints
  for (const c of constraints) {
    if (c.type !== 'HARD') continue;
    if (c.code === 'MAX_FACULTY_DAILY_HOURS') {
      const targets = matchingFacultyIds(c, faculty);
      const maxP = c.parameters?.maximumPeriods;
      const maxH = c.parameters?.maximumHours ?? c.parameters?.maximum;
      for (const fid of targets) {
        for (const day of configuration.days) {
          if (maxP !== undefined && (facDayPeriods.get(`${fid}-${day}`) || 0) > maxP) {
            throw makeError(`Constraint MAX_FACULTY_DAILY_HOURS exceeded on ${day}`, 'CONSTRAINT_VIOLATION');
          }
          if (maxH !== undefined && (facDayMinutes.get(`${fid}-${day}`) || 0) > maxH * 60 + 1e-6) {
            throw makeError(`Constraint MAX_FACULTY_DAILY_HOURS exceeded on ${day}`, 'CONSTRAINT_VIOLATION');
          }
        }
      }
    } else if (c.code === 'MAX_FACULTY_WEEKLY_HOURS') {
      const targets = matchingFacultyIds(c, faculty);
      const maxP = c.parameters?.maximumPeriods;
      const maxH = c.parameters?.maximumHours ?? c.parameters?.maximum;
      for (const fid of targets) {
        if (maxP !== undefined && (facWeekPeriods.get(fid) || 0) > maxP) {
          throw makeError(`Constraint MAX_FACULTY_WEEKLY_HOURS exceeded`, 'CONSTRAINT_VIOLATION');
        }
        if (maxH !== undefined && (facWeekMinutes.get(fid) || 0) > maxH * 60 + 1e-6) {
          throw makeError(`Constraint MAX_FACULTY_WEEKLY_HOURS exceeded`, 'CONSTRAINT_VIOLATION');
        }
      }
    } else if (c.code === 'MAX_CONSECUTIVE_LECTURES') {
      const k = c.parameters?.maximum ?? 3;
      if (['FACULTY', 'DEPARTMENT', 'COLLEGE'].includes(c.scope)) {
        const targets = matchingFacultyIds(c, faculty);
        for (const fid of targets) {
          for (const day of configuration.days) {
            const idxSet = facDayIndices.get(`${fid}-${day}`) || new Set();
            for (const run of runs) {
              for (let i = 0; i <= run.length - (k + 1); i++) {
                if (run.slice(i, i + k + 1).every((idx) => idxSet.has(idx))) {
                  throw makeError(`Constraint MAX_CONSECUTIVE_LECTURES (${k}) exceeded on ${day}`, 'CONSTRAINT_VIOLATION');
                }
              }
            }
          }
        }
      }
      if (['DIVISION', 'COLLEGE'].includes(c.scope)) {
        const targetDivs =
          c.scope === 'DIVISION' && c.target?.divisionId
            ? [c.target.divisionId.toString()]
            : divisions.map((d) => d.id.toString());
        for (const divId of targetDivs) {
          for (const day of configuration.days) {
            const idxSet = divDayIndices.get(`${divId}-${day}`) || new Set();
            for (const run of runs) {
              for (let i = 0; i <= run.length - (k + 1); i++) {
                if (run.slice(i, i + k + 1).every((idx) => idxSet.has(idx))) {
                  throw makeError(`Constraint MAX_CONSECUTIVE_LECTURES (${k}) exceeded for division on ${day}`, 'CONSTRAINT_VIOLATION');
                }
              }
            }
          }
        }
      }
    } else if (c.code === 'MINIMUM_FACULTY_BREAK') {
      const afterK = c.parameters?.afterConsecutivePeriods ?? 2;
      const brkLen = c.parameters?.breakDurationPeriods ?? 1;
      const targets = matchingFacultyIds(c, faculty);
      for (const fid of targets) {
        for (const day of configuration.days) {
          const idxSet = facDayIndices.get(`${fid}-${day}`) || new Set();
          for (const run of runs) {
            for (let i = 0; i <= run.length - (afterK + brkLen); i++) {
              const kSlice = run.slice(i, i + afterK);
              const bSlice = run.slice(i + afterK, i + afterK + brkLen);
              if (kSlice.every((idx) => idxSet.has(idx)) && bSlice.some((idx) => idxSet.has(idx))) {
                throw makeError(`Constraint MINIMUM_FACULTY_BREAK violated on ${day}`, 'CONSTRAINT_VIOLATION');
              }
            }
          }
        }
      }
    } else if (c.code === 'AVOID_GAPS') {
      const maxGaps = c.parameters?.maxGapsPerDay ?? 0;
      const targetDivs =
        c.scope === 'DIVISION' && c.target?.divisionId
          ? [c.target.divisionId.toString()]
          : divisions.map((d) => d.id.toString());
      for (const divId of targetDivs) {
        for (const day of configuration.days) {
          const idxSet = divDayIndices.get(`${divId}-${day}`);
          if (!idxSet || idxSet.size < 2) continue;
          const sorted = [...idxSet].sort((a, b) => a - b);
          let gaps = 0;
          for (let idx = sorted[0] + 1; idx < sorted[sorted.length - 1]; idx++) {
            if (!idxSet.has(idx)) gaps += 1;
          }
          if (gaps > maxGaps) {
            throw makeError(`Constraint AVOID_GAPS exceeded on ${day} (${gaps} gaps > ${maxGaps})`, 'CONSTRAINT_VIOLATION');
          }
        }
      }
    }
  }

  return true;
}

module.exports = {
  validateTimetableHardened,
  timeToMinutes,
};
