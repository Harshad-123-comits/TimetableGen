const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const app = require('../index');
const CollegeConfig = require('../models/CollegeConfig');
const { AcademicYear, Semester, Department, Division } = require('../models/AcademicHierarchy');
const { Faculty, FacultyAvailability } = require('../models/Faculty');
const ResourceType = require('../models/ResourceType');
const Resource = require('../models/Resource');
const SessionGenerationService = require('../services/sessionService');
const Constraint = require('../models/Constraint');
const { seedInitialAdmin } = require('../scripts/seedAdmin');

let mongoServer;
let adminToken;
let dept;
let sem;
let divA;
let fac1;
let fac2;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  const collections = await mongoose.connection.db.collections();
  for (const col of collections) {
    await col.deleteMany({});
  }

  await seedInitialAdmin({
    name: 'Admin',
    email: 'admin@test.edu',
    password: 'Password123!',
  });
  const reg = await request(app).post('/api/auth/login').send({
    email: 'admin@test.edu',
    password: 'Password123!',
  });
  adminToken = reg.body.token;

  await CollegeConfig.create({
    name: 'Test College',
    workingDays: ['Monday', 'Tuesday'],
    collegeStartTime: '09:00',
    collegeEndTime: '15:00',
    periods: [
      { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60, type: 'TEACHING' },
      { id: 'P2', name: 'P2', startTime: '10:00', endTime: '11:00', durationMinutes: 60, type: 'TEACHING' },
      { id: 'P3', name: 'P3', startTime: '13:00', endTime: '14:00', durationMinutes: 60, type: 'TEACHING' },
    ],
    breaks: [],
  });

  const yr = await AcademicYear.create({ name: '2026-27' });
  sem = await Semester.create({ name: 'Sem 5', academicYearId: yr._id });
  dept = await Department.create({ name: 'CSE', code: 'CSE' });
  divA = await Division.create({ name: 'Div A', departmentId: dept._id, semesterId: sem._id });

  fac1 = await Faculty.create({ name: 'Dr. Sharma', employeeId: 'E1', departmentId: dept._id });
  fac2 = await Faculty.create({ name: 'Prof. Iyer', employeeId: 'E2', departmentId: dept._id });
  await FacultyAvailability.create([
    {
      facultyId: fac1._id,
      schedule: [
        { day: 'Monday', availablePeriods: ['P1', 'P2', 'P3'] },
        { day: 'Tuesday', availablePeriods: ['P1', 'P2', 'P3'] },
      ],
    },
    {
      facultyId: fac2._id,
      schedule: [
        { day: 'Monday', availablePeriods: ['P1', 'P2', 'P3'] },
        { day: 'Tuesday', availablePeriods: ['P1', 'P2', 'P3'] },
      ],
    },
  ]);

  const rtRoom = await ResourceType.create({ name: 'Classroom' });
  await Resource.create([
    { name: 'Room 101', code: 'R101', resourceTypeId: rtRoom._id, resourceCategory: 'ROOM', capacity: 60 },
    { name: 'Room 102', code: 'R102', resourceTypeId: rtRoom._id, resourceCategory: 'ROOM', capacity: 60 },
  ]);

  await SessionGenerationService.generateSessionsForSubject({
    name: 'Operating Systems',
    code: 'CS501',
    departmentId: dept._id,
    semesterId: sem._id,
    divisionId: divA._id,
    type: 'THEORY',
    requiredPeriodsPerWeek: 2,
    periodsPerSession: 1,
    minimumCapacity: 40,
    eligibleFacultyIds: [fac1._id],
  });

  await SessionGenerationService.generateSessionsForSubject({
    name: 'Networks',
    code: 'CS502',
    departmentId: dept._id,
    semesterId: sem._id,
    divisionId: divA._id,
    type: 'THEORY',
    requiredPeriodsPerWeek: 1,
    periodsPerSession: 1,
    minimumCapacity: 40,
    eligibleFacultyIds: [fac2._id],
  });
});

describe('Phase D: Pre-check, AI Constraint Preview, Lock, Re-solve Unlocked & AI Edit', () => {
  it('runs precheck and blocks on capacity/faculty errors until fixed', async () => {
    const auth = { Authorization: `Bearer ${adminToken}` };

    // Initially valid (3 periods needed, 6 slots available)
    const okPre = await request(app)
      .post('/api/scheduler/precheck')
      .set(auth)
      .send({ semesterId: sem._id.toString(), divisionIds: [divA._id.toString()] });
    expect(okPre.statusCode).toBe(200);
    expect(okPre.body.canGenerate).toBe(true);
    expect(okPre.body.errors).toHaveLength(0);

    // Introduce blocking error: add a subject requiring 10 periods/week -> exceeds 6 division slots
    await SessionGenerationService.generateSessionsForSubject({
      name: 'Overload Subject',
      code: 'CS999',
      departmentId: dept._id,
      semesterId: sem._id,
      divisionId: divA._id,
      type: 'THEORY',
      requiredPeriodsPerWeek: 10,
      periodsPerSession: 1,
      eligibleFacultyIds: [fac2._id],
    });

    const badPre = await request(app)
      .post('/api/scheduler/precheck')
      .set(auth)
      .send({ semesterId: sem._id.toString(), divisionIds: [divA._id.toString()] });
    expect(badPre.statusCode).toBe(200);
    expect(badPre.body.canGenerate).toBe(false);
    expect(badPre.body.errors.some((e) => e.code === 'DIVISION_CAPACITY_EXCEEDED')).toBe(true);
  });

  it('previews constraint impact and flags unsupported constraint codes', async () => {
    const auth = { Authorization: `Bearer ${adminToken}` };

    const supported = await request(app)
      .post('/api/constraints/preview-impact')
      .set(auth)
      .send({
        candidateConstraint: {
          code: 'MAX_CONSECUTIVE_LECTURES',
          type: 'HARD',
          scope: 'FACULTY',
          target: { facultyId: fac1._id.toString() },
          parameters: { maximum: 2 },
        },
      });
    expect(supported.statusCode).toBe(200);
    expect(supported.body.supportedBySolver).toBe(true);
    expect(supported.body.affectedSessionCount).toBe(2);
    // Dry-run does not save
    expect(await Constraint.countDocuments({})).toBe(0);

    const unsupported = await request(app)
      .post('/api/constraints/preview-impact')
      .set(auth)
      .send({
        candidateConstraint: {
          code: 'CUSTOM_UNSUPPORTED_RULE',
          type: 'HARD',
          scope: 'COLLEGE',
        },
      });
    expect(unsupported.statusCode).toBe(200);
    expect(unsupported.body.supportedBySolver).toBe(false);
  });

  it('supports locking a session, re-solving unlocked sessions, and AI edit preview/apply', async () => {
    const auth = { Authorization: `Bearer ${adminToken}` };
    const genRes = await request(app)
      .post('/api/scheduler/generate')
      .set(auth)
      .send({ semesterId: sem._id.toString(), divisionIds: [divA._id.toString()] });

    expect(genRes.statusCode).toBe(200);
    expect(['OPTIMAL', 'FEASIBLE']).toContain(genRes.body.status);
    const ttId = genRes.body.timetableId;
    const firstEntry = genRes.body.timetable[0];

    // Lock first entry
    const lockRes = await request(app)
      .patch(`/api/scheduler/timetables/${ttId}/lock`)
      .set(auth)
      .send({ sessionId: firstEntry.sessionId, locked: true, expectedVersion: genRes.body.version });
    expect(lockRes.statusCode).toBe(200);
    const lockedEntry = lockRes.body.entries.find((e) => String(e.sessionId) === String(firstEntry.sessionId));
    expect(lockedEntry.locked).toBe(true);

    // Re-solve unlocked keeps lockedEntry in exact same day & startPeriodId
    const resolveRes = await request(app)
      .post(`/api/scheduler/timetables/${ttId}/resolve-unlocked`)
      .set(auth)
      .send({ expectedVersion: lockRes.body.version });
    expect(resolveRes.statusCode).toBe(200);
    const afterResolveLocked = resolveRes.body.entries.find(
      (e) => String(e.sessionId) === String(firstEntry.sessionId)
    );
    expect(afterResolveLocked.locked).toBe(true);
    expect(afterResolveLocked.day).toBe(firstEntry.day);
    expect(afterResolveLocked.startPeriodId).toBe(firstEntry.startPeriodId);

    // AI edit preview (using local fallback when GEMINI_API_KEY is absent/placeholder)
    const origKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const previewRes = await request(app)
      .post(`/api/scheduler/timetables/${ttId}/ai-edit-preview`)
      .set(auth)
      .send({ naturalLanguage: 'Move Dr. Sharma lectures to the morning' });
    if (origKey !== undefined) process.env.GEMINI_API_KEY = origKey;

    expect(previewRes.statusCode).toBe(200);
    expect(previewRes.body.supportedBySolver).toBe(true);
    expect(previewRes.body.previewEntries.length).toBeGreaterThan(0);

    // Apply preview
    const applyRes = await request(app)
      .post(`/api/scheduler/timetables/${ttId}/ai-edit-apply`)
      .set(auth)
      .send({
        previewEntries: previewRes.body.previewEntries,
        expectedVersion: resolveRes.body.version,
        proposal: previewRes.body.proposal,
      });
    expect(applyRes.statusCode).toBe(200);
    expect(applyRes.body.version).toBe(resolveRes.body.version + 1);
  }, 45000);

  it('creates a global COLLEGE constraint without explicit name or target ID', async () => {
    const auth = { Authorization: `Bearer ${adminToken}` };
    const createRes = await request(app)
      .post('/api/constraints')
      .set(auth)
      .send({
        code: 'MAX_CONSECUTIVE_LECTURES',
        type: 'HARD',
        scope: 'COLLEGE',
        target: {},
        parameters: { maximum: 2 },
      });
    expect(createRes.statusCode).toBe(201);
    expect(createRes.body.name).toBe('Maximum Consecutive Lectures');
    expect(createRes.body.scope).toBe('COLLEGE');
  });
});
