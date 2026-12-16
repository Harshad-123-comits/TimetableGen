const registry = {
  MAX_CONSECUTIVE_LECTURES: {
    code: 'MAX_CONSECUTIVE_LECTURES',
    name: 'Maximum Consecutive Lectures',
    description: 'Limits the number of consecutive teaching periods for a faculty member or division.',
    allowedScopes: ['FACULTY', 'DEPARTMENT', 'DIVISION', 'COLLEGE'],
    allowedTypes: ['HARD', 'SOFT'],
    schedulerImplementation: 'cp_sat_max_consecutive_lectures', // Phase 8 mapping
    parameters: {
      maximum: {
        type: 'integer',
        required: true,
        minimum: 1
      }
    }
  },
  PREFERRED_END_TIME: {
    code: 'PREFERRED_END_TIME',
    name: 'Preferred End Time',
    description: 'Preferably finish teaching by a specific time.',
    allowedScopes: ['FACULTY', 'DIVISION'],
    allowedTypes: ['SOFT'],
    schedulerImplementation: 'cp_sat_preferred_end_time',
    parameters: {
      endTime: {
        type: 'string', // Format: HH:mm
        required: true
      }
    }
  },
  MAX_FACULTY_DAILY_HOURS: {
    code: 'MAX_FACULTY_DAILY_HOURS',
    name: 'Maximum Faculty Daily Hours',
    description: 'Limits total daily teaching hours/periods for a faculty member.',
    allowedScopes: ['FACULTY', 'DEPARTMENT', 'COLLEGE'],
    allowedTypes: ['HARD', 'SOFT'],
    schedulerImplementation: 'cp_sat_max_daily_hours',
    parameters: {
      maximumPeriods: {
        type: 'integer',
        required: true,
        minimum: 1
      }
    }
  },
  MINIMUM_FACULTY_BREAK: {
    code: 'MINIMUM_FACULTY_BREAK',
    name: 'Minimum Faculty Break',
    description: 'Ensures a minimum break duration between classes or after a set number of consecutive classes.',
    allowedScopes: ['FACULTY', 'DEPARTMENT', 'COLLEGE'],
    allowedTypes: ['HARD', 'SOFT'],
    schedulerImplementation: 'cp_sat_min_faculty_break',
    parameters: {
      afterConsecutivePeriods: {
        type: 'integer',
        required: true,
        minimum: 1
      },
      breakDurationPeriods: {
        type: 'integer',
        required: true,
        minimum: 1
      }
    }
  },
  AVOID_GAPS: {
    code: 'AVOID_GAPS',
    name: 'Avoid Student Gaps',
    description: 'Avoid gaps between classes for students in a given day.',
    allowedScopes: ['DIVISION', 'BATCH', 'COLLEGE'],
    allowedTypes: ['HARD', 'SOFT'],
    schedulerImplementation: 'cp_sat_avoid_gaps',
    parameters: {
      maxGapsPerDay: {
        type: 'integer',
        required: false,
        minimum: 0
      }
    }
  }
};

const SOLVER_SUPPORTED_HARD = new Set([
  'MAX_FACULTY_DAILY_HOURS',
  'MAX_FACULTY_WEEKLY_HOURS',
  'MAX_CONSECUTIVE_LECTURES',
  'CONSECUTIVE_SESSION_REQUIRED',
  'MINIMUM_FACULTY_BREAK',
  'AVOID_GAPS',
]);

const SOLVER_SUPPORTED_SOFT = new Set([
  'FACULTY_PREFERRED_DAY',
  'FACULTY_PREFERRED_PERIOD',
  'PREFERRED_RESOURCE',
  'AVOID_LATE_PERIODS',
  'PREFERRED_END_TIME',
  'MAX_CONSECUTIVE_LECTURES',
  'MAX_FACULTY_DAILY_HOURS',
  'MINIMUM_FACULTY_BREAK',
  'AVOID_GAPS',
]);

function isSolverSupported(code, type = 'HARD') {
  if (!code) return false;
  if (type === 'SOFT') return SOLVER_SUPPORTED_SOFT.has(code);
  return SOLVER_SUPPORTED_HARD.has(code);
}

module.exports = {
  registry,
  SOLVER_SUPPORTED_HARD,
  SOLVER_SUPPORTED_SOFT,
  isSolverSupported,
  getConstraintDefinition: (code) => registry[code],
};
