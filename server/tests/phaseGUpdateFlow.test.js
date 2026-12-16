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
const Timetable = require('../models/Timetable');

let mongoServer;
let adminToken;
let cseHodToken;
let cseDept;
let eceDept;
let sem;
let cseDiv;
let eceDiv;
let fac1;
let sharedFac;
let room1;
let room2;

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

  await CollegeConfig.create({
    name: 'Test College',
    workingDays: ['Monday', 'Tuesday'],
    collegeStartTime: '09:00',
    collegeEndTime: '12:00',
    periods: [
      { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60, type: 'TEACHING' },
      { id: 'P2', name: 'P2', startTime: '10:00', endTime: '11:00', durationMinutes: 60, type: 'TEACHING' },
    ],
    breaks: [{ id: 'L1', name: 'Lunch', startTime: '11:00', endTime: '12:00', type: 'LUNCH' }],
  });

  const yr = await AcademicYear.create({ name: '2026-27' });
  sem = await Semester.create({ name: 'Sem 5', academicYearId: yr._id });
  cseDept = await Department.create({ name: 'Computer Science', code: 'CSE' });
  eceDept = await Department.create({ name: 'Electronics', code: 'ECE' });
  cseDiv = await Division.create({ name: 'CSE Div A', year: '3rd Year', departmentId: cseDept._id, semesterId: sem._id });
  eceDiv = await Division.create({ name: 'ECE Div A', year: '3rd Year', departmentId: eceDept._id, semesterId: sem._id });

  fac1 = await Faculty.create({ name: 'Prof CSE', employeeId: 'F1', departmentId: cseDept._id });
  sharedFac = await Faculty.create({ name: 'Prof Shared', employeeId: 'F2', departmentId: eceDept._id });
  for (const f of [fac1, sharedFac]) {
    await FacultyAvailability.create({
      facultyId: f._id,
      schedule: [
        { day: 'Monday', availablePeriods: ['P1', 'P2'] },
        { day: 'Tuesday', availablePeriods: ['P1', 'P2'] },
      ],
    });
  }

  const rtRoom = await ResourceType.create({ name: 'Classroom' });
  room1 = await Resource.create({ name: 'Room 101', code: 'R101', resourceTypeId: rtRoom._id, resourceCategory: 'ROOM', capacity: 60 });
  room2 = await Resource.create({ name: 'Room 102', code: 'R102', resourceTypeId: rtRoom._id, resourceCategory: 'ROOM', capacity: 60 });

  const adminReg = await request(app).post('/api/auth/register').send({
    name: 'Admin',
    email: 'admin@test.edu',
    password: 'Password123!',
  });
  adminToken = adminReg.body.token;

  const cseHod = await request(app)
    .post('/api/auth/register')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ name: 'CSE HOD', email: 'csehod@test.edu', password: 'Password123!', role: 'HOD', department: 'CSE' });
  cseHodToken = cseHod.body.token;
});

describe('Phase G: Update Existing Timetable Flow', () => {
  it('creates draft v+1 keeping published read-only, validates around published/fixed, flags clashes for impact report, and publishes v2 archiving v1', async () => {
    const cseSub = await SessionGenerationService.generateSessionsForSubject({
      name: 'Algorithms',
      code: 'CS301',
      departmentId: cseDept._id,
      semesterId: sem._id,
      divisionId: cseDiv._id,
      type: 'THEORY',
      requiredPeriodsPerWeek: 1,
      periodsPerSession: 1,
      eligibleFacultyIds: [fac1._id, sharedFac._id],
    });

    const eceSub = await SessionGenerationService.generateSessionsForSubject({
      name: 'Signals',
      code: 'EC301',
      departmentId: eceDept._id,
      semesterId: sem._id,
      divisionId: eceDiv._id,
      type: 'THEORY',
      requiredPeriodsPerWeek: 1,
      periodsPerSession: 1,
      eligibleFacultyIds: [sharedFac._id],
    });

    const csePublishedV1 = await Timetable.create({
      status: 'PUBLISHED',
      version: 1,
      academicContext: { semesterId: sem._id, departmentId: cseDept._id, divisionIds: [cseDiv._id] },
      entries: [
        {
          sessionId: cseSub.sessions[0]._id,
          subjectId: cseSub.subject._id,
          facultyId: fac1._id,
          resourceId: room1._id,
          divisionId: cseDiv._id,
          day: 'Monday',
          startPeriodId: 'P1',
          periodIds: ['P1'],
          locked: false,
        },
      ],
    });

    // Another department already has an EXTERNAL_FIXED timetable occupying sharedFac on Monday P1
    await Timetable.create({
      status: 'EXTERNAL_FIXED',
      isFixed: true,
      version: 1,
      academicContext: { semesterId: sem._id, departmentId: eceDept._id, divisionIds: [eceDiv._id] },
      entries: [
        {
          sessionId: eceSub.sessions[0]._id,
          subjectId: eceSub.subject._id,
          facultyId: sharedFac._id,
          resourceId: room2._id,
          divisionId: eceDiv._id,
          day: 'Monday',
          startPeriodId: 'P1',
          periodIds: ['P1'],
        },
      ],
    });

    // Published timetable cannot be mutated directly via move
    const mutatePubRes = await request(app)
      .put(`/api/scheduler/timetables/${csePublishedV1._id}/move`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sessionId: cseSub.sessions[0]._id.toString(),
        targetDay: 'Tuesday',
        targetStartPeriodId: 'P1',
        expectedVersion: 1,
      });
    expect(mutatePubRes.statusCode).toBe(403);

    // Create Draft v2 from Published v1
    const draftRes = await request(app)
      .post(`/api/scheduler/timetables/${csePublishedV1._id}/create-draft`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(draftRes.statusCode).toBe(200);
    const draftV2 = draftRes.body;
    expect(draftV2.status).toBe('DRAFT');
    expect(draftV2.version).toBe(2);

    // Published v1 remains unchanged
    const v1After = await Timetable.findById(csePublishedV1._id);
    expect(v1After.status).toBe('PUBLISHED');

    // Move session in draft v2 to Tuesday P1
    const moveRes = await request(app)
      .put(`/api/scheduler/timetables/${draftV2._id}/move`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sessionId: cseSub.sessions[0]._id.toString(),
        targetDay: 'Tuesday',
        targetStartPeriodId: 'P1',
        expectedVersion: draftV2.version,
      });
    expect(moveRes.statusCode).toBe(200);

    // Validate draft v2 -> valid + solver feasible
    const validRes = await request(app)
      .post(`/api/scheduler/timetables/${draftV2._id}/validate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(validRes.statusCode).toBe(200);
    expect(validRes.body.isValid).toBe(true);
    expect(validRes.body.nodeValid).toBe(true);
    expect(validRes.body.solverFeasible).toBe(true);
    expect(validRes.body.needsImpactReport).toBe(false);
    expect(validRes.body.timetable.status).toBe('VALIDATED');

    // If draft v2 introduces a direct clash with ECE's FIXED timetable (sharedFac at Monday P1), validate flags needsImpactReport
    await Timetable.findByIdAndUpdate(draftV2._id, {
      $set: {
        'entries.0.facultyId': sharedFac._id,
        'entries.0.day': 'Monday',
        'entries.0.startPeriodId': 'P1',
        'entries.0.periodIds': ['P1'],
      },
    });

    const clashValidRes = await request(app)
      .post(`/api/scheduler/timetables/${draftV2._id}/validate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(clashValidRes.statusCode).toBe(200);
    expect(clashValidRes.body.isValid).toBe(false);
    expect(clashValidRes.body.needsImpactReport).toBe(true);

    // Restore valid faculty & slot, re-validate, and push through Approval -> Publish
    await Timetable.findByIdAndUpdate(draftV2._id, {
      $set: {
        'entries.0.facultyId': fac1._id,
        'entries.0.day': 'Tuesday',
        'entries.0.startPeriodId': 'P1',
        'entries.0.periodIds': ['P1'],
      },
    });
    const reValidRes = await request(app)
      .post(`/api/scheduler/timetables/${draftV2._id}/validate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(reValidRes.body.isValid).toBe(true);

    const reqApp = await request(app)
      .post(`/api/scheduler/timetables/${draftV2._id}/request-approval`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ expectedVersion: reValidRes.body.timetable.version });
    expect(reqApp.statusCode).toBe(200);

    const approve = await request(app)
      .post(`/api/scheduler/timetables/${draftV2._id}/approve`)
      .set('Authorization', `Bearer ${cseHodToken}`)
      .send({ expectedVersion: reqApp.body.version });
    expect(approve.statusCode).toBe(200);

    const publish = await request(app)
      .post(`/api/scheduler/timetables/${draftV2._id}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ expectedVersion: approve.body.version });
    expect(publish.statusCode).toBe(200);
    expect(publish.body.status).toBe('PUBLISHED');

    const v1Archived = await Timetable.findById(csePublishedV1._id);
    expect(v1Archived.status).toBe('ARCHIVED');
  }, 60000);
});
