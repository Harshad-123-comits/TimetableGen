const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../index');
const CollegeConfig = require('../models/CollegeConfig');
const { AcademicYear, Semester, Department, Division, Batch } = require('../models/AcademicHierarchy');
const { Faculty, FacultyAvailability, FacultyLeave } = require('../models/Faculty');
const ResourceType = require('../models/ResourceType');
const Resource = require('../models/Resource');
const Timetable = require('../models/Timetable');
const SessionGenerationService = require('../services/sessionService');
const { buildSchedulerInput } = require('../services/schedulerService');
const { runPrecheck } = require('../services/precheckService');
const { revalidateAllTimetables } = require('../scripts/revalidateAll');
const entityResolutionService = require('../services/entityResolutionService');
const ImportSession = require('../models/ImportSession');
const User = require('../models/User');
const { seedInitialAdmin } = require('../scripts/seedAdmin');

let mongoServer;
let adminToken;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
}, 30000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
}, 30000);

beforeEach(async () => {
  const collections = await mongoose.connection.db.collections();
  for (const col of collections) {
    await col.deleteMany({});
  }
  await User.deleteMany({});
  await seedInitialAdmin({
    name: 'Audit Admin',
    email: 'auditadmin@example.com',
    password: 'Password123!',
  });
  const reg = await request(app).post('/api/auth/login').send({
    email: 'auditadmin@example.com',
    password: 'Password123!',
  });
  adminToken = reg.body.token;
});

describe('Phase 1 Logic Audit Tests', () => {
  it('maps IST midnight FacultyLeave date (2026-08-17T00:00:00+05:30 -> Sunday UTC) to IST Monday cleanly', async () => {
    await CollegeConfig.create({
      name: 'IST College',
      workingDays: ['Monday', 'Tuesday'],
      collegeStartTime: '09:00',
      collegeEndTime: '11:00',
      periods: [
        { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60 },
        { id: 'P2', name: 'P2', startTime: '10:00', endTime: '11:00', durationMinutes: 60 },
      ],
      breaks: [],
    });
    const yr = await AcademicYear.create({ name: '2026-27' });
    const sem = await Semester.create({ name: 'Sem 1', academicYearId: yr._id });
    const dept = await Department.create({ name: 'CSE', code: 'CSE' });
    const div = await Division.create({ name: 'Div A', departmentId: dept._id, semesterId: sem._id });
    const fac = await Faculty.create({ name: 'Prof. IST', employeeId: 'E_IST', departmentId: dept._id });

    // Monday Aug 17 2026 00:00 IST == Sunday Aug 16 2026 18:30:00Z!
    await FacultyLeave.create({
      facultyId: fac._id,
      date: new Date('2026-08-17T00:00:00+05:30'),
      type: 'FULL_DAY',
      reason: 'Monday IST Leave',
    });

    const input = await buildSchedulerInput({ semesterId: sem._id, departmentId: dept._id, divisionIds: [div._id] });
    const facInput = input.faculty.find((f) => f.id === fac._id.toString());
    expect(facInput.leaves).toHaveLength(1);
    expect(facInput.leaves[0].date).toBe('2026-08-17');

    // Also verify precheck treats that Monday leave as Monday (leaving 0 free slots if only Monday is available!)
    await FacultyAvailability.create({
      facultyId: fac._id,
      schedule: [{ day: 'Monday', availablePeriods: ['P1', 'P2'] }],
    });
    const rt = await ResourceType.create({ name: 'Room' });
    await Resource.create({ name: 'R1', code: 'R1', resourceTypeId: rt._id, resourceCategory: 'ROOM', capacity: 60 });
    await SessionGenerationService.generateSessionsForSubject({
      name: 'Algo',
      code: 'CS101',
      departmentId: dept._id,
      semesterId: sem._id,
      divisionId: div._id,
      type: 'THEORY',
      requiredPeriodsPerWeek: 1,
      periodsPerSession: 1,
      eligibleFacultyIds: [fac._id],
      requiredResourceTypeId: rt._id,
    });

    const pre = await runPrecheck({ semesterId: sem._id, departmentId: dept._id, divisionIds: [div._id] });
    expect(pre.items.some((i) => i.code === 'FACULTY_AVAILABILITY_INSUFFICIENT')).toBe(true);
  });

  it('precheck catches break-split multi-period block infeasibility (NO_VALID_TIME_BLOCK) & fixed+new weekly hours overflow', async () => {
    await CollegeConfig.create({
      name: 'BreakSplit College',
      workingDays: ['Monday'],
      collegeStartTime: '09:00',
      collegeEndTime: '12:00',
      periods: [
        { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60 },
        { id: 'P2', name: 'P2', startTime: '11:00', endTime: '12:00', durationMinutes: 60 },
      ],
      // Break sits right between P1 and P2 so NO 2-period contiguous run exists!
      breaks: [{ id: 'B1', name: 'Break', startTime: '10:00', endTime: '11:00', type: 'SHORT' }],
    });
    const yr = await AcademicYear.create({ name: '2026-27' });
    const sem = await Semester.create({ name: 'Sem 1', academicYearId: yr._id });
    const dept = await Department.create({ name: 'CSE', code: 'CSE' });
    const divA = await Division.create({ name: 'Div A', departmentId: dept._id, semesterId: sem._id });
    const divB = await Division.create({ name: 'Div B', departmentId: dept._id, semesterId: sem._id });
    await Batch.create({ name: 'A1', divisionId: divA._id });
    const fac = await Faculty.create({ name: 'Prof. Busy', employeeId: 'EB1', departmentId: dept._id, maxHoursPerWeek: 1 });
    await FacultyAvailability.create({
      facultyId: fac._id,
      schedule: [{ day: 'Monday', availablePeriods: ['P1', 'P2'] }],
    });
    const rt = await ResourceType.create({ name: 'Lab' });
    const lab = await Resource.create({ name: 'Lab 1', code: 'L1', resourceTypeId: rt._id, resourceCategory: 'LAB', capacity: 60, workstations: 30 });

    const { subject } = await SessionGenerationService.generateSessionsForSubject({
      name: 'Lab 2h',
      code: 'LAB2',
      departmentId: dept._id,
      semesterId: sem._id,
      divisionId: divA._id,
      type: 'PRACTICAL',
      requiredPeriodsPerWeek: 2,
      periodsPerSession: 2,
      eligibleFacultyIds: [fac._id],
      requiredResourceTypeId: rt._id,
    });

    // External fixed timetable already uses fac for 1 hour -> total becomes 3h > maxHoursPerWeek (1h)
    await Timetable.create({
      status: 'EXTERNAL_FIXED',
      isFixed: true,
      academicContext: { academicYearId: yr._id, semesterId: sem._id, departmentId: dept._id, divisionIds: [divB._id] },
      entries: [
        {
          sessionId: new mongoose.Types.ObjectId(),
          subjectId: subject._id,
          facultyId: fac._id,
          resourceId: lab._id,
          divisionId: divB._id,
          day: 'Monday',
          startPeriodId: 'P2',
          periodIds: ['P2'],
        },
      ],
    });

    const pre = await runPrecheck({ semesterId: sem._id, departmentId: dept._id, divisionIds: [divA._id] });
    expect(pre.canGenerate).toBe(false);
    expect(pre.items.some((i) => i.code === 'NO_VALID_TIME_BLOCK')).toBe(true);
    expect(pre.items.some((i) => i.code === 'FACULTY_WEEKLY_HOURS_EXCEEDED')).toBe(true);
  });

  it('CSV import parses BOM + quoted commas + quoted newlines AND detects ambiguous faculty matches instead of guessing', async () => {
    await CollegeConfig.create({
      name: 'CSV College',
      workingDays: ['Monday'],
      collegeStartTime: '09:00',
      collegeEndTime: '11:00',
      periods: [
        { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60 },
        { id: 'P2', name: 'P2', startTime: '10:00', endTime: '11:00', durationMinutes: 60 },
      ],
      breaks: [],
    });
    const yr = await AcademicYear.create({ name: '2026-27' });
    const sem = await Semester.create({ name: 'Sem 1', academicYearId: yr._id });
    const dept = await Department.create({ name: 'CSE', code: 'CSE' });
    const div = await Division.create({ name: 'Div A', departmentId: dept._id, semesterId: sem._id });
    const rt = await ResourceType.create({ name: 'Room' });
    await Resource.create({ name: 'Room, North', code: 'R101', resourceTypeId: rt._id, resourceCategory: 'ROOM', capacity: 60 });
    await Faculty.create({ name: 'Prof. Patil', employeeId: 'E1', departmentId: dept._id });
    await Faculty.create({ name: 'Prof. Patil', employeeId: 'E2', departmentId: dept._id });
    const facs = await Faculty.find({ departmentId: dept._id }).sort({ employeeId: 1 });
    const f1 = facs[0];
    const f2 = facs[1];

    await SessionGenerationService.generateSessionsForSubject({
      name: 'Data Structures, Part 1',
      code: 'CS201',
      departmentId: dept._id,
      semesterId: sem._id,
      divisionId: div._id,
      type: 'THEORY',
      requiredPeriodsPerWeek: 1,
      periodsPerSession: 1,
      eligibleFacultyIds: [f1._id, f2._id],
      requiredResourceTypeId: rt._id,
    });

    // 1. Ambiguous faculty name ("Prof. Patil" matches two faculty) must return row error, NOT guess E1!
    const bomCsv = `\uFEFFday,startPeriod,subjectCode,facultyEmployeeId,roomCode,divisionName,notes\r\nMonday,P1,"Data Structures, Part 1",Prof. Patil,"Room, North",Div A,"Line 1\nLine 2"\r\n`;
    const ambRes = await request(app)
      .post('/api/import/csv')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('academicContext', JSON.stringify({ academicYearId: yr._id, semesterId: sem._id, departmentId: dept._id, divisionIds: [div._id] }))
      .attach('file', Buffer.from(bomCsv, 'utf8'), 'ambig.csv');
    expect(ambRes.statusCode).toBe(400);
    expect(ambRes.body.rowErrors?.length).toBeGreaterThan(0);

    // 2. Disambiguated by employeeId + quoted commas & quoted newlines succeeds cleanly
    const cleanCsv = `\uFEFFday,startPeriod,subjectCode,facultyEmployeeId,roomCode,divisionName,notes\r\nMonday,P1,"Data Structures, Part 1",E2,R101,Div A,"Multi-line\nnote"\r\n`;
    const okRes = await request(app)
      .post('/api/import/csv')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('academicContext', JSON.stringify({ academicYearId: yr._id, semesterId: sem._id, departmentId: dept._id, divisionIds: [div._id] }))
      .attach('file', Buffer.from(cleanCsv, 'utf8'), 'clean.csv');
    expect(okRes.statusCode).toBe(201);
    expect(okRes.body.entries).toHaveLength(1);
    expect(String(okRes.body.entries[0].facultyId)).toBe(String(f2._id));
  });

  it('entityResolutionService marks ambiguous PERIOD matches as AMBIGUOUS instead of silently picking first substring match', async () => {
    await CollegeConfig.create({
      name: 'Period Ambig College',
      workingDays: ['Monday'],
      collegeStartTime: '09:00',
      collegeEndTime: '12:00',
      periods: [
        { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60 },
        { id: 'P10', name: 'P10', startTime: '10:00', endTime: '11:00', durationMinutes: 60 },
      ],
      breaks: [],
    });
    const resolved = await entityResolutionService.resolveEntities({
      entries: [{ day: 'Monday', startPeriodReference: { text: '0' } }],
    });
    const periodEnt = resolved.find((e) => e.type === 'PERIOD');
    expect(periodEnt.status).toBe('AMBIGUOUS');
    expect(periodEnt.matches.length).toBeGreaterThanOrEqual(2);
  });

  it('precheck does NOT false-positive on parallel batch practicals sharing a single slot and 2-batch lab', async () => {
    await CollegeConfig.create({
      name: 'No False Positive College',
      workingDays: ['Monday'],
      collegeStartTime: '09:00',
      collegeEndTime: '11:00',
      periods: [
        { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60 },
        { id: 'P2', name: 'P2', startTime: '10:00', endTime: '11:00', durationMinutes: 60 },
      ],
      breaks: [],
    });
    const yr = await AcademicYear.create({ name: '2026-27' });
    const sem = await Semester.create({ name: 'Sem 1', academicYearId: yr._id });
    const dept = await Department.create({ name: 'CSE', code: 'CSE' });
    const div = await Division.create({ name: 'Div A', departmentId: dept._id, semesterId: sem._id });
    const b1 = await Batch.create({ name: 'B1', divisionId: div._id });
    const b2 = await Batch.create({ name: 'B2', divisionId: div._id });
    const f1 = await Faculty.create({ name: 'Fac 1', employeeId: 'F1', departmentId: dept._id });
    const f2 = await Faculty.create({ name: 'Fac 2', employeeId: 'F2', departmentId: dept._id });
    const rtLab = await ResourceType.create({ name: 'Lab' });
    await Resource.create({
      name: 'Lab 1',
      code: 'L1',
      resourceTypeId: rtLab._id,
      resourceCategory: 'LAB',
      capacity: 60,
      workstations: 40,
      maxSimultaneousBatches: 2,
    });
    await SessionGenerationService.generateSessionsForSubject({
      name: 'Parallel Lab',
      code: 'LAB1',
      departmentId: dept._id,
      semesterId: sem._id,
      divisionId: div._id,
      type: 'PRACTICAL',
      requiredPeriodsPerWeek: 2,
      periodsPerSession: 2,
      batchIds: [b1._id, b2._id],
      eligibleFacultyIds: [f1._id, f2._id],
      requiredResourceTypeId: rtLab._id,
    });

    const pre = await runPrecheck({ semesterId: sem._id, departmentId: dept._id, divisionIds: [div._id] });
    expect(pre.canGenerate).toBe(true);
    expect(pre.errors).toEqual([]);
  });

  it('OCR create-draft rejects missing/unresolved entities cleanly AND avoids duplicate sessionId reuse on multi-session subjects', async () => {
    await CollegeConfig.create({
      name: 'OCR College',
      workingDays: ['Monday', 'Tuesday'],
      collegeStartTime: '09:00',
      collegeEndTime: '11:00',
      periods: [
        { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60 },
        { id: 'P2', name: 'P2', startTime: '10:00', endTime: '11:00', durationMinutes: 60 },
      ],
      breaks: [],
    });
    const yr = await AcademicYear.create({ name: '2026-27' });
    const sem = await Semester.create({ name: 'Sem 1', academicYearId: yr._id });
    const dept = await Department.create({ name: 'CSE', code: 'CSE' });
    const div = await Division.create({ name: 'Div A', departmentId: dept._id, semesterId: sem._id });
    const fac = await Faculty.create({ name: 'Prof. Patil', employeeId: 'FP1', departmentId: dept._id });
    const rt = await ResourceType.create({ name: 'Room' });
    const resRoom = await Resource.create({ name: 'Room 1', code: 'R1', resourceTypeId: rt._id, resourceCategory: 'ROOM', capacity: 60 });
    const { subject } = await SessionGenerationService.generateSessionsForSubject({
      name: 'OS',
      code: 'CS301',
      departmentId: dept._id,
      semesterId: sem._id,
      divisionId: div._id,
      type: 'THEORY',
      requiredPeriodsPerWeek: 2,
      periodsPerSession: 1,
      eligibleFacultyIds: [fac._id],
      requiredResourceTypeId: rt._id,
    });

    // Missing entity -> 400 UNRESOLVED_ENTITIES
    const unresolvedImp = await ImportSession.create({
      status: 'REVIEW_REQUIRED',
      academicContext: { academicYearId: yr._id, semesterId: sem._id, departmentId: dept._id, divisionIds: [div._id] },
      geminiProposal: { days: ['Monday'], periods: ['09:00'], entries: [{ day: 'Monday', startPeriodReference: { text: '09:00' }, subjectReference: { text: 'Ghost Subject' } }] },
      entities: [{ type: 'SUBJECT', rawText: 'Ghost Subject', status: 'UNRESOLVED' }],
    });
    const unresRes = await request(app)
      .post(`/api/import/timetable/${unresolvedImp._id}/create-draft`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(unresRes.statusCode).toBe(400);
    expect(unresRes.body.error.code).toBe('UNRESOLVED_ENTITIES');

    // Multi-session subject (2 sessions/week): two OCR entries must bind distinct sessionIds
    const multiImp = await ImportSession.create({
      status: 'REVIEW_REQUIRED',
      academicContext: { academicYearId: yr._id, semesterId: sem._id, departmentId: dept._id, divisionIds: [div._id] },
      geminiProposal: {
        days: ['Monday', 'Tuesday'],
        periods: ['09:00'],
        entries: [
          { day: 'Monday', startPeriodReference: { text: '09:00' }, subjectReference: { text: 'OS' }, facultyReference: { text: 'Patil' }, roomReference: { text: 'R1' } },
          { day: 'Tuesday', startPeriodReference: { text: '09:00' }, subjectReference: { text: 'OS' }, facultyReference: { text: 'Patil' }, roomReference: { text: 'R1' } },
        ],
      },
      entities: [
        { type: 'SUBJECT', rawText: 'OS', status: 'RESOLVED', resolvedId: subject._id },
        { type: 'FACULTY', rawText: 'Patil', status: 'RESOLVED', resolvedId: fac._id },
        { type: 'RESOURCE', rawText: 'R1', status: 'RESOLVED', resolvedId: resRoom._id },
        { type: 'DAY', rawText: 'Monday', status: 'RESOLVED', resolvedValue: 'Monday' },
        { type: 'DAY', rawText: 'Tuesday', status: 'RESOLVED', resolvedValue: 'Tuesday' },
        { type: 'PERIOD', rawText: '09:00', status: 'RESOLVED', resolvedValue: 'P1' },
      ],
    });
    const multiRes = await request(app)
      .post(`/api/import/timetable/${multiImp._id}/create-draft`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(multiRes.statusCode).toBe(200);
    expect(multiRes.body.entries).toHaveLength(2);
    expect(String(multiRes.body.entries[0].sessionId)).not.toBe(String(multiRes.body.entries[1].sessionId));
  });

  it('revalidate:all script checks existing timetables read-only and reports failures with reasons', async () => {
    await CollegeConfig.create({
      name: 'Reval College',
      workingDays: ['Monday', 'Saturday'],
      collegeStartTime: '09:00',
      collegeEndTime: '11:00',
      periods: [
        { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60 },
        { id: 'P2', name: 'P2', startTime: '10:00', endTime: '11:00', durationMinutes: 60 },
      ],
      breaks: [],
      daySchedules: [{ day: 'Saturday', enabledPeriodIds: ['P1'] }],
    });
    const yr = await AcademicYear.create({ name: '2026-27' });
    const sem = await Semester.create({ name: 'Sem 1', academicYearId: yr._id });
    const dept = await Department.create({ name: 'CSE', code: 'CSE' });
    const div = await Division.create({ name: 'Div A', departmentId: dept._id, semesterId: sem._id });
    const fac = await Faculty.create({ name: 'Dr. Reval', employeeId: 'ER1', departmentId: dept._id });
    const rt = await ResourceType.create({ name: 'Room' });
    const resRoom = await Resource.create({ name: 'R1', code: 'R1', resourceTypeId: rt._id, resourceCategory: 'ROOM', capacity: 60 });
    const { subject, sessions } = await SessionGenerationService.generateSessionsForSubject({
      name: 'Algo',
      code: 'CS101',
      departmentId: dept._id,
      semesterId: sem._id,
      divisionId: div._id,
      type: 'THEORY',
      requiredPeriodsPerWeek: 1,
      periodsPerSession: 1,
      eligibleFacultyIds: [fac._id],
      requiredResourceTypeId: rt._id,
    });

    // Insert timetable violating daySchedules (Saturday P2 is disabled!)
    await Timetable.create({
      status: 'DRAFT',
      version: 1,
      academicContext: { academicYearId: yr._id, semesterId: sem._id, departmentId: dept._id, divisionIds: [div._id] },
      entries: [
        {
          sessionId: sessions[0]._id,
          subjectId: subject._id,
          facultyId: fac._id,
          resourceId: resRoom._id,
          divisionId: div._id,
          day: 'Saturday',
          startPeriodId: 'P2',
          periodIds: ['P2'],
        },
      ],
    });

    const rep = await revalidateAllTimetables();
    expect(rep.total).toBe(1);
    expect(rep.failed).toBe(1);
    expect(rep.results[0].code).toBe('DAY_SCHEDULE_PERIOD_DISABLED');
    // Confirm read-only (DB document unchanged)
    expect(await Timetable.countDocuments()).toBe(1);
  });
});
