const { z } = require('zod');

const objectIdString = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid ObjectId format');
const optionalObjectId = z.union([objectIdString, z.literal(''), z.null()]).optional().transform((v) => (v === '' ? undefined : v));
const timeHHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be in HH:mm format');

// --- Auth Schemas ---
const registerSchema = {
  body: z.object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
    email: z.string().trim().email('Please provide a valid email').toLowerCase(),
    password: z.string().min(6, 'Password must be at least 6 characters').max(128),
    role: z.enum(['ADMIN', 'FACULTY']).optional(),
    department: z.string().trim().max(100).optional(),
    facultyId: optionalObjectId,
  }),
};

const loginSchema = {
  body: z.object({
    email: z.string().trim().email('Please provide a valid email').toLowerCase(),
    password: z.string().min(1, 'Password is required'),
  }),
};

const refreshSchema = {
  body: z.object({
    refreshToken: z.string().min(10, 'Refresh token is required'),
  }),
};

// --- Academic Hierarchy Schemas ---
const academicYearCreateSchema = {
  body: z.object({
    name: z.string().trim().min(1, 'Academic year name is required').max(100),
    startDate: z.union([z.string(), z.date()]).optional(),
    endDate: z.union([z.string(), z.date()]).optional(),
    isActive: z.boolean().optional(),
  }),
};

const academicYearUpdateSchema = {
  params: z.object({ id: objectIdString }),
  body: academicYearCreateSchema.body.partial(),
};

const semesterCreateSchema = {
  body: z.object({
    name: z.string().trim().min(1, 'Semester name is required').max(100),
    academicYearId: objectIdString,
    isActive: z.boolean().optional(),
  }),
};

const semesterUpdateSchema = {
  params: z.object({ id: objectIdString }),
  body: semesterCreateSchema.body.partial(),
};

const departmentCreateSchema = {
  body: z.object({
    name: z.string().trim().min(1, 'Department name is required').max(100),
    code: z.string().trim().min(1, 'Department code is required').max(30),
    isActive: z.boolean().optional(),
  }),
};

const departmentUpdateSchema = {
  params: z.object({ id: objectIdString }),
  body: departmentCreateSchema.body.partial(),
};

const divisionCreateSchema = {
  body: z.object({
    name: z.string().trim().min(1, 'Division name is required').max(100),
    year: z.string().trim().max(50).optional(),
    departmentId: objectIdString,
    semesterId: objectIdString,
    isActive: z.boolean().optional(),
  }),
};

const divisionUpdateSchema = {
  params: z.object({ id: objectIdString }),
  body: divisionCreateSchema.body.partial(),
};

const batchCreateSchema = {
  body: z.object({
    name: z.string().trim().min(1, 'Batch name is required').max(100),
    divisionId: objectIdString,
    isActive: z.boolean().optional(),
  }),
};

const batchUpdateSchema = {
  params: z.object({ id: objectIdString }),
  body: batchCreateSchema.body.partial(),
};

// --- College Config Schema ---
const periodSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  name: z.string().trim().min(1),
  startTime: timeHHMM,
  endTime: timeHHMM,
  durationMinutes: z.number().positive(),
  type: z.enum(['TEACHING', 'BREAK', 'LUNCH', 'ACTIVITY', 'RESERVED']).optional(),
  enabled: z.boolean().optional(),
});

const breakSchema = z.object({
  _id: z.string().optional(),
  name: z.string().trim().min(1),
  startTime: timeHHMM,
  endTime: timeHHMM,
  type: z.string().optional(),
});

const dayScheduleSchema = z.object({
  day: z.string().min(1),
  endTime: z.string().optional(),
  enabledPeriodIds: z.array(z.string()).default([]),
});

const configUpdateSchema = {
  body: z.object({
    name: z.string().trim().min(1, 'College name is required').max(150),
    workingDays: z.array(z.string().min(1)).min(1, 'At least one working day is required'),
    collegeStartTime: timeHHMM,
    collegeEndTime: timeHHMM,
    periods: z.array(periodSchema).optional().default([]),
    breaks: z.array(breakSchema).optional().default([]),
    daySchedules: z.array(dayScheduleSchema).optional().default([]),
  }),
};

// --- Faculty Schemas ---
const facultyCreateSchema = {
  body: z.object({
    name: z.string().trim().min(1, 'Faculty name is required').max(120),
    employeeId: z.string().trim().min(1, 'Employee ID is required').max(50),
    departmentId: objectIdString,
    designation: z.string().trim().max(100).optional(),
    maxHoursPerDay: z.number().min(1).max(24).optional(),
    maxHoursPerWeek: z.number().min(1).max(168).optional(),
    maxConsecutivePeriods: z.number().min(1).max(12).optional(),
    requiresBreak: z.boolean().optional(),
    minBreaksPerDay: z.number().min(0).max(10).optional(),
    minBreakDurationMinutes: z.number().min(0).max(240).optional(),
    preferredBreakPeriods: z.array(z.string()).optional(),
    mandatoryBreakPeriods: z.array(z.string()).optional(),
    preferredTeachingPeriods: z.array(z.string()).optional(),
    isActive: z.boolean().optional(),
  }),
};

const facultyUpdateSchema = {
  params: z.object({ id: objectIdString }),
  body: facultyCreateSchema.body.partial(),
};

const facultyAvailabilitySchema = {
  params: z.object({ id: objectIdString }),
  body: z.object({
    schedule: z.array(
      z.object({
        day: z.string().min(1),
        availablePeriods: z.array(z.string()),
      })
    ),
  }),
};

const facultyLeaveSchema = {
  params: z.object({ id: objectIdString }),
  body: z
    .object({
      date: z.union([z.string().min(1), z.date()]),
      type: z.enum(['FULL_DAY', 'PARTIAL']),
      fromPeriod: z.string().optional(),
      toPeriod: z.string().optional(),
      reason: z.string().max(500).optional(),
    })
    .refine(
      (data) => data.type !== 'PARTIAL' || (Boolean(data.fromPeriod) && Boolean(data.toPeriod)),
      { message: 'Partial leave requires fromPeriod and toPeriod' }
    ),
};

// --- Subject Schemas ---
const subjectCreateSchema = {
  body: z.object({
    name: z.string().trim().min(1, 'Subject name is required').max(150),
    code: z.string().trim().min(1, 'Subject code is required').max(40),
    departmentId: objectIdString,
    semesterId: objectIdString,
    divisionId: objectIdString,
    year: z.string().trim().max(50).optional(),
    batchId: optionalObjectId,
    type: z.enum(['THEORY', 'PRACTICAL', 'TUTORIAL', 'SEMINAR', 'PROJECT', 'ACTIVITY']),
    requiredPeriodsPerWeek: z.number().int().min(1).max(50),
    periodsPerSession: z.number().int().min(1).max(12).optional().default(1),
    labBlockLength: z.number().int().min(1).max(12).optional(),
    minSessionsPerWeek: z.number().int().min(0).optional(),
    maxSessionsPerDay: z.number().int().min(1).max(12).optional(),
    requiredResourceTypeId: optionalObjectId,
    minimumCapacity: z.number().int().min(1).optional(),
    requiredEquipmentIds: z.array(objectIdString).optional(),
    laboratoryMandatory: z.boolean().optional(),
    preferredResourceId: optionalObjectId,
    minimumWorkstations: z.number().int().min(0).optional(),
    requiredSimultaneousBatches: z.number().int().min(1).optional(),
    isElective: z.boolean().optional(),
    electiveGroup: z.string().trim().max(100).optional(),
    isShared: z.boolean().optional(),
    sharedDivisionIds: z.array(objectIdString).optional(),
    allowCrossDepartmentFaculty: z.boolean().optional(),
    allowCrossDepartmentResources: z.boolean().optional(),
    preferredDays: z.array(z.string()).optional(),
    preferredPeriods: z.array(z.string()).optional(),
    eligibleFacultyIds: z.array(objectIdString).optional(),
    isActive: z.boolean().optional(),
  }),
};

const subjectUpdateSchema = {
  params: z.object({ id: objectIdString }),
  body: subjectCreateSchema.body.partial(),
};

// --- Equipment Schemas ---
const equipmentCreateSchema = {
  body: z.object({
    name: z.string().trim().min(1, 'Equipment name is required').max(100),
    code: z.string().trim().min(1, 'Equipment code is required').max(40),
    description: z.string().max(500).optional(),
    active: z.boolean().optional(),
  }),
};

const equipmentUpdateSchema = {
  params: z.object({ id: objectIdString }),
  body: equipmentCreateSchema.body.partial(),
};

// --- Resource & ResourceType Schemas ---
const resourceTypeCreateSchema = {
  body: z.object({
    name: z.string().trim().min(1, 'Resource type name is required').max(100),
    description: z.string().max(500).optional(),
  }),
};

const resourceTypeUpdateSchema = {
  params: z.object({ id: objectIdString }),
  body: resourceTypeCreateSchema.body.partial(),
};

const resourceCreateSchema = {
  body: z.object({
    name: z.string().trim().min(1, 'Resource name is required').max(120),
    code: z.string().trim().min(1, 'Resource code is required').max(40),
    resourceTypeId: objectIdString,
    resourceCategory: z.enum(['ROOM', 'LAB', 'OTHER']),
    capacity: z.number().int().min(1),
    departmentId: optionalObjectId,
    availability: z
      .array(
        z.object({
          day: z.string().min(1),
          periodIds: z.array(z.string()),
        })
      )
      .optional(),
    equipmentIds: z.array(objectIdString).optional(),
    workstations: z.number().int().min(0).optional(),
    maxSimultaneousBatches: z.number().int().min(1).optional(),
    specialRequirements: z.array(z.string()).optional(),
    isActive: z.boolean().optional(),
  }),
};

const resourceUpdateSchema = {
  params: z.object({ id: objectIdString }),
  body: resourceCreateSchema.body.partial(),
};

// --- Resource Validation Schema ---
const checkFeasibilitySchema = {
  body: z
    .object({
      sessionId: objectIdString.optional(),
      requirements: z.record(z.string(), z.any()).optional(),
      day: z.string().optional(),
      periodId: z.string().optional(),
    })
    .refine((d) => Boolean(d.sessionId) || Boolean(d.requirements), {
      message: 'Must provide either sessionId or requirements object',
    }),
};

// --- Constraint Schemas ---
const constraintCreateSchema = {
  body: z.object({
    code: z.string().trim().min(1),
    name: z.string().trim().min(1).optional(),
    description: z.string().max(500).optional(),
    enabled: z.boolean().optional(),
    type: z.enum(['HARD', 'SOFT']),
    priority: z.number().optional(),
    weight: z.number().optional(),
    scope: z.enum([
      'COLLEGE',
      'ACADEMIC_YEAR',
      'SEMESTER',
      'DEPARTMENT',
      'DIVISION',
      'BATCH',
      'FACULTY',
      'SUBJECT',
      'SESSION',
      'RESOURCE',
      'RESOURCE_TYPE',
    ]),
    target: z.record(z.string(), z.any()).optional(),
    parameters: z.record(z.string(), z.any()).optional(),
    source: z.enum(['MANUAL', 'GEMINI', 'SYSTEM']).optional(),
    naturalLanguageInput: z.string().optional(),
    status: z.enum(['PENDING_REVIEW', 'ACTIVE', 'ARCHIVED']).optional(),
  }),
};

const constraintUpdateSchema = {
  params: z.object({ id: objectIdString }),
  body: constraintCreateSchema.body.partial(),
};

const constraintStatusSchema = {
  params: z.object({ id: objectIdString }),
  body: z.object({
    status: z.enum(['PENDING_REVIEW', 'ACTIVE', 'ARCHIVED']),
  }),
};

const aiParseSchema = {
  body: z.object({
    naturalLanguage: z.string().trim().min(1, 'Missing naturalLanguage input').max(1000),
  }),
};

// --- Scheduler Schemas ---
const generateTimetableSchema = {
  body: z.object({
    academicYearId: z.string().optional(),
    semesterId: z.string().min(1, 'Missing semesterId'),
    departmentId: z.string().optional(),
    divisionIds: z.array(z.string().min(1)).min(1, 'At least one divisionId is required'),
    timeLimitSeconds: z.number().min(5).max(300).optional(),
    randomSeed: z.number().int().optional(),
  }),
};

const validateMoveSchema = {
  body: z.object({
    timetableId: objectIdString,
    sessionId: z.string().min(1),
    targetDay: z.string().min(1),
    targetStartPeriodId: z.string().min(1),
  }),
};

const moveSessionSchema = {
  params: z.object({ id: objectIdString }),
  body: z.object({
    sessionId: z.string().min(1),
    targetDay: z.string().min(1),
    targetStartPeriodId: z.string().min(1),
    expectedVersion: z.number().int().optional(),
  }),
};

// --- Semester Calendar Schemas ---
const calendarWeekdayEnum = z.enum(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);
const calendarHolidaySchema = z.object({
  date: z.string().min(8),
  name: z.string().min(1),
});
const calendarVacationSchema = z.object({
  from: z.string().min(8),
  to: z.string().min(8),
  name: z.string().min(1),
});
const calendarNoTeachingSchema = z.object({
  from: z.string().min(8),
  to: z.string().min(8),
  reason: z.string().min(1),
});
const calendarOverrideSchema = z.object({
  date: z.string().min(8),
  followsWeekday: calendarWeekdayEnum,
});

const calendarCreateSchema = {
  body: z.object({
    academicYearId: objectIdString,
    semesterId: objectIdString,
    departmentId: objectIdString.optional().nullable().or(z.literal('')),
    name: z.string().optional(),
    startDate: z.string().min(8),
    endDate: z.string().min(8),
    workingWeekdays: z.array(calendarWeekdayEnum).optional(),
    holidays: z.array(calendarHolidaySchema).optional(),
    vacations: z.array(calendarVacationSchema).optional(),
    noTeachingRanges: z.array(calendarNoTeachingSchema).optional(),
    dayOverrides: z.array(calendarOverrideSchema).optional(),
  }),
};

const calendarUpdateSchema = {
  params: z.object({ id: objectIdString }),
  body: z.object({
    departmentId: objectIdString.optional().nullable().or(z.literal('')),
    name: z.string().optional(),
    startDate: z.string().min(8).optional(),
    endDate: z.string().min(8).optional(),
    workingWeekdays: z.array(calendarWeekdayEnum).optional(),
    holidays: z.array(calendarHolidaySchema).optional(),
    vacations: z.array(calendarVacationSchema).optional(),
    noTeachingRanges: z.array(calendarNoTeachingSchema).optional(),
    dayOverrides: z.array(calendarOverrideSchema).optional(),
  }),
};

// --- Wizard Session Schemas ---
const wizardSessionSaveSchema = {
  params: z.object({
    type: z.enum(['WEEKLY', 'UPDATE', 'weekly', 'update']),
  }),
  body: z.object({
    currentStep: z.number().int().min(1).max(20).optional(),
    context: z.record(z.string(), z.any()).optional(),
    stepData: z.record(z.string(), z.any()).optional(),
    status: z.enum(['IN_PROGRESS', 'COMPLETED', 'ABANDONED']).optional(),
  }),
};

module.exports = {
  objectIdString,
  registerSchema,
  loginSchema,
  refreshSchema,
  academicYearCreateSchema,
  academicYearUpdateSchema,
  semesterCreateSchema,
  semesterUpdateSchema,
  departmentCreateSchema,
  departmentUpdateSchema,
  divisionCreateSchema,
  divisionUpdateSchema,
  batchCreateSchema,
  batchUpdateSchema,
  configUpdateSchema,
  facultyCreateSchema,
  facultyUpdateSchema,
  facultyAvailabilitySchema,
  facultyLeaveSchema,
  subjectCreateSchema,
  subjectUpdateSchema,
  equipmentCreateSchema,
  equipmentUpdateSchema,
  resourceTypeCreateSchema,
  resourceTypeUpdateSchema,
  resourceCreateSchema,
  resourceUpdateSchema,
  checkFeasibilitySchema,
  constraintCreateSchema,
  constraintUpdateSchema,
  constraintStatusSchema,
  aiParseSchema,
  generateTimetableSchema,
  validateMoveSchema,
  moveSessionSchema,
  wizardSessionSaveSchema,
  calendarCreateSchema,
  calendarUpdateSchema,
};
