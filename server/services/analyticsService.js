const { timeToMinutes } = require('./timetableValidator');

function computeAnalytics(timetable, schedulerInput) {
  const { entries } = timetable;
  const { configuration, faculty, resources, sessions } = schedulerInput;
  
  // Create quick lookups
  const facultyMap = new Map(faculty.map(f => [f.id, f]));
  const resourceMap = new Map(resources.map(r => [r.id, r]));
  const sessionMap = new Map(sessions.map(s => [s.id, s]));
  const periodMap = new Map(configuration.periods.map(p => [p.id, p]));
  
  const facultyStats = new Map();
  const resourceStats = new Map();
  const divisionStats = new Map();

  let totalTeachingHours = 0;
  
  // Calculate period durations
  const periodDurations = new Map();
  for (const p of configuration.periods) {
    const mins = timeToMinutes(p.endTime) - timeToMinutes(p.startTime);
    periodDurations.set(p.id, mins);
  }

  const workingDays = configuration.workingDays || configuration.days || [];
  const activePeriodsCount = workingDays.length * configuration.periods.length; // Base available

  // Init stats
  faculty.forEach(f => {
    facultyStats.set(f.id, {
      facultyId: f.id,
      facultyName: f.name,
      sessionCount: 0,
      teachingMinutes: 0,
      maxWeeklyHours: f.maxHoursPerWeek || f.maxWeeklyHours || 40 // Default if missing
    });
  });

  resources.forEach(r => {
    // Actually available periods = workingDays * periods - unavailable periods
    // Simplified: Just use activePeriodsCount unless resource has specific availability logic
    resourceStats.set(r.id, {
      resourceId: r.id,
      resourceName: r.name,
      resourceType: r.type,
      occupiedPeriods: 0,
      availablePeriods: activePeriodsCount
    });
  });

  // Traverse entries
  for (const entry of entries) {
    const s = sessionMap.get(entry.sessionId.toString());
    if (!s) continue; // Should not happen in validated timetables

    const divisionId = entry.divisionId.toString();
    if (!divisionStats.has(divisionId)) {
      divisionStats.set(divisionId, {
        sessionCount: 0,
        teachingMinutes: 0
      });
    }

    let durationMins = 0;
    for (const pid of entry.periodIds) {
      durationMins += periodDurations.get(pid) || 60;
    }

    const facId = entry.facultyId.toString();
    if (facultyStats.has(facId)) {
      const fs = facultyStats.get(facId);
      fs.sessionCount += 1;
      fs.teachingMinutes += durationMins;
    }

    const resId = entry.resourceId?.toString();
    if (resId && resourceStats.has(resId)) {
      const rs = resourceStats.get(resId);
      rs.occupiedPeriods += entry.periodIds.length;
    }

    const ds = divisionStats.get(divisionId);
    ds.sessionCount += 1;
    ds.teachingMinutes += durationMins;

    totalTeachingHours += (durationMins / 60);
  }

  // Format Faculty Stats
  const formattedFacultyStats = Array.from(facultyStats.values()).map(fs => {
    const teachingHours = fs.teachingMinutes / 60;
    return {
      ...fs,
      teachingHours,
      dailyHours: workingDays.length > 0 ? teachingHours / workingDays.length : 0,
      weeklyHours: teachingHours,
      utilizationPercentage: fs.maxWeeklyHours > 0 ? (teachingHours / fs.maxWeeklyHours) * 100 : 0
    };
  });

  // Format Resource Stats
  const formattedResourceStats = Array.from(resourceStats.values()).map(rs => {
    return {
      ...rs,
      utilizationPercentage: rs.availablePeriods > 0 ? (rs.occupiedPeriods / rs.availablePeriods) * 100 : 0
    };
  });

  // Format Division Stats
  const formattedDivisionStats = Array.from(divisionStats.entries()).map(([divId, ds]) => ({
    divisionId: divId,
    ...ds,
    teachingHours: ds.teachingMinutes / 60,
    dailySessions: workingDays.length > 0 ? ds.sessionCount / workingDays.length : 0
  }));

  return {
    timetableSummary: {
      qualityScore: timetable.qualityScore || 0,
      objectiveValue: timetable.solverStatistics?.objectiveValue || null,
      solverStatus: timetable.status,
      solverRuntime: timetable.solverStatistics?.wallTime || 0,
      totalTeachingHours,
      totalSessions: entries.length,
      status: timetable.status,
      version: timetable.version
    },
    facultyWorkload: formattedFacultyStats,
    resourceUtilization: formattedResourceStats,
    divisionAnalytics: formattedDivisionStats
  };
}

module.exports = { computeAnalytics };
