class ConstraintConflictAnalyzer {
  analyze(constraints) {
    const conflicts = [];

    // Group constraints by code and target to check for direct contradictions
    const grouped = {};
    for (const c of constraints) {
      if (!c.enabled) continue;
      
      const key = `${c.code}_${c.scope}_${JSON.stringify(c.target)}`;
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(c);
    }

    // Basic heuristic checks
    for (const [_key, group] of Object.entries(grouped)) {
      if (group.length > 1) {
        // e.g. Two HARD MAX_FACULTY_DAILY_HOURS for the same faculty
        if (group[0].code === 'MAX_FACULTY_DAILY_HOURS') {
          conflicts.push(`Multiple MAX_FACULTY_DAILY_HOURS constraints found for target. They may conflict if values differ.`);
        }
      }
    }

    return {
      hasConflicts: conflicts.length > 0,
      conflicts
    };
  }
}

module.exports = new ConstraintConflictAnalyzer();
