const { buildSchedulerInput } = require('./schedulerService');

/**
 * Parses time strings like "08:30" to minutes from midnight
 */
const timeToMinutes = (timeStr) => {
  if (!timeStr) return 0;
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
};

/**
 * Validates a timetable against the full CollegeConfig and rules.
 */
function validateTimetableHardened(timetableJson, schedulerInput) {
  if (timetableJson.status === 'INFEASIBLE' || timetableJson.status === 'ERROR' || timetableJson.status === 'UNKNOWN') return;
  
  const entries = timetableJson.timetable || [];
  
  const { configuration, faculty, sessions, resources, divisions, batches, constraints } = schedulerInput;
  
  // 1. Period Ordering and Timing Validation
  // Load periods and sort by startTime
  const allPeriods = [...configuration.periods].sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
  const periodIndexMap = new Map();
  allPeriods.forEach((p, index) => periodIndexMap.set(p.id, { ...p, index }));

  // Load breaks
  const breaks = configuration.breaks.map(b => ({
    ...b,
    startMins: timeToMinutes(b.startTime),
    endMins: timeToMinutes(b.endTime)
  }));

  const sessionMap = new Map();
  sessions.forEach(s => sessionMap.set(s.id, s));

  const facultyMap = new Map();
  faculty.forEach(f => facultyMap.set(f.id, f));

  const resourceMap = new Map();
  resources.forEach(r => resourceMap.set(r.id, r));

  // Collisions Tracking
  const facultyPeriodMap = new Map();
  const roomPeriodMap = new Map();
  const divisionPeriodMap = new Map();
  const batchPeriodMap = new Map();

  const sessionCounts = {};

  for (const entry of entries) {
    const sessionIdStr = entry.sessionId.toString();
    sessionCounts[sessionIdStr] = (sessionCounts[sessionIdStr] || 0) + 1;
    
    const session = sessionMap.get(sessionIdStr);
    if (!session) throw new Error(`Unknown session ${entry.sessionId}`);

    // Enrich for persistence
    entry.subjectId = session.subjectId;
    entry.divisionId = session.divisionId;
    entry.batchIds = session.batchId ? [session.batchId] : [];

    const fac = facultyMap.get(entry.facultyId.toString());
    if (!fac) throw new Error(`Unknown faculty ${entry.facultyId}`);

    const res = resourceMap.get(entry.resourceId.toString());
    if (!res) throw new Error(`Unknown resource ${entry.resourceId}`);

    if (!configuration.days.includes(entry.day)) {
      throw new Error(`Invalid day ${entry.day}`);
    }

    // 2. Validate Period Duration & Consecutive Flow
    if (entry.periodIds.length !== session.durationPeriods) {
      throw new Error(`Session ${session.id} expects ${session.durationPeriods} periods but occupied ${entry.periodIds.length}`);
    }

    const occupiedPeriods = entry.periodIds.map(pid => {
      const p = periodIndexMap.get(pid);
      if (!p) throw new Error(`Invalid period ID ${pid}`);
      return p;
    });

    // Sort occupied periods
    occupiedPeriods.sort((a, b) => a.index - b.index);

    if (occupiedPeriods[0].id !== entry.startPeriodId) {
      throw new Error(`Session ${session.id} startPeriodId ${entry.startPeriodId} does not match earliest occupied period ${occupiedPeriods[0].id}`);
    }

    // Check consecutive bounds and breaks
    if (occupiedPeriods.length > 1) {
      for (let i = 0; i < occupiedPeriods.length - 1; i++) {
        const curr = occupiedPeriods[i];
        const next = occupiedPeriods[i + 1];

        if (next.index - curr.index !== 1) {
          throw new Error(`Session ${session.id} periods are not consecutive: ${curr.id} and ${next.id}`);
        }

        // 3. Break Validation: session must not cross a configured break
        const currEnd = timeToMinutes(curr.endTime);
        const nextStart = timeToMinutes(next.startTime);

        // If there's a gap between consecutive teaching periods, check if it overlaps a break
        if (currEnd < nextStart) {
          const crossesBreak = breaks.some(b => 
             // If break starts at or before the gap starts, and ends at or after the gap ends
             (b.startMins >= currEnd && b.endMins <= nextStart) ||
             (b.startMins < nextStart && b.endMins > currEnd)
          );
          if (crossesBreak) {
            const error = new Error(`The selected ${session.durationPeriods}-period session crosses the configured break.`);
            error.code = 'SESSION_CROSSES_BREAK';
            throw error;
          }
        }
      }
    }

    // Faculty availability/leave check (simplified for now based on available array)
    const facAvail = fac.availability.find(a => a.day === entry.day);
    if (facAvail && facAvail.availablePeriods.length > 0) {
      for (const pid of entry.periodIds) {
        if (!facAvail.availablePeriods.includes(pid)) {
          const err = new Error(`Faculty ${fac.name} is not available on ${entry.day} period ${pid}`);
          err.code = 'FACULTY_UNAVAILABLE';
          throw err;
        }
      }
    }

    // TODO: Advanced check for leaves mapping dates to days
    // TODO: Resource compatibility (capacity, type)
    if (session.resourceRequirement) {
       if (session.resourceRequirement.minimumCapacity && res.capacity < session.resourceRequirement.minimumCapacity) {
         throw new Error(`Resource ${res.name} capacity (${res.capacity}) is less than required (${session.resourceRequirement.minimumCapacity})`);
       }
    }

    // Collisions
    for (const periodId of entry.periodIds) {
      const dayPeriod = `${entry.day}-${periodId}`;
      
      const facKey = `${entry.facultyId}-${dayPeriod}`;
      if (facultyPeriodMap.has(facKey)) {
        const err = new Error(`Faculty collision: ${fac.name} is already teaching during ${dayPeriod}`);
        err.code = 'FACULTY_CONFLICT';
        throw err;
      }
      facultyPeriodMap.set(facKey, entry);
      
      const roomKey = `${entry.resourceId}-${dayPeriod}`;
      if (roomPeriodMap.has(roomKey)) {
        const err = new Error(`Resource collision: ${res.name} is occupied during ${dayPeriod}`);
        err.code = 'RESOURCE_CONFLICT';
        throw err;
      }
      roomPeriodMap.set(roomKey, entry);

      const divKey = `${session.divisionId}-${dayPeriod}`;
      if (divisionPeriodMap.has(divKey)) throw new Error(`Division collision: Division has multiple sessions during ${dayPeriod}`);
      divisionPeriodMap.set(divKey, entry);

      if (entry.batchIds && entry.batchIds.length > 0) {
        for (const batchId of entry.batchIds) {
          const batchKey = `${batchId}-${dayPeriod}`;
          if (batchPeriodMap.has(batchKey)) throw new Error(`Batch collision: Batch has multiple sessions during ${dayPeriod}`);
          batchPeriodMap.set(batchKey, entry);
        }
      } else if (session.batchId) {
        // Fallback if frontend dragged an unpopulated array
        const batchKey = `${session.batchId}-${dayPeriod}`;
        if (batchPeriodMap.has(batchKey)) throw new Error(`Batch collision: Batch has multiple sessions during ${dayPeriod}`);
        batchPeriodMap.set(batchKey, entry);
      }
    }
  }

  // Exactly once validation
  for (const s of sessions) {
    if (sessionCounts[s.id] !== 1) {
      throw new Error(`Session ${s.id} is scheduled ${sessionCounts[s.id] || 0} times instead of exactly once.`);
    }
  }

  return true;
}

module.exports = {
  validateTimetableHardened,
  timeToMinutes
};
