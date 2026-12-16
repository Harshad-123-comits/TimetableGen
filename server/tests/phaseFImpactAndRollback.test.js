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
const TimetableAuditLog = require('../models/TimetableAuditLog');

let mongoServer;
let adminToken;
let eceHodToken;
let cseHodToken;
let cseDept;
let eceDept;
let sem;
let cseDiv;
let eceDiv;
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
  cseDiv = await Division.create({ name: 'CSE Div A', departmentId: cseDept._id, semesterId: sem._id });
  eceDiv = await Division.create({ name: 'ECE Div A', departmentId: eceDept._id, semesterId: sem._id });

  sharedFac = await Faculty.create({ name: 'Prof Shared', employeeId: 'F1', departmentId: cseDept._id });
  await FacultyAvailability.create({
    facultyId: sharedFac._id,
    schedule: [
      { day: 'Monday', availablePeriods: ['P1', 'P2'] },
      { day: 'Tuesday', availablePeriods: ['P1', 'P2'] },
    ],
  });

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

  const eceHod = await request(app)
    .post('/api/auth/register')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ name: 'ECE HOD', email: 'ecehod@test.edu', password: 'Password123!', role: 'HOD', department: 'ECE' });
  eceHodToken = eceHod.body.token;
});

describe('Phase F: Impact Report, HOD Approval Gate, Cascade Guard & Rollback', () => {
  it('computes minimal-disruption impact report, requires affected HOD approval, creates draft v+1, and rejects depth > 1 cascades', async () => {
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

    const cseSub = await SessionGenerationService.generateSessionsForSubject({
      name: 'Algorithms',
      code: 'CS301',
      departmentId: cseDept._id,
      semesterId: sem._id,
      divisionId: cseDiv._id,
      type: 'THEORY',
      requiredPeriodsPerWeek: 1,
      periodsPerSession: 1,
      eligibleFacultyIds: [sharedFac._id],
    });

    // ECE timetable is already PUBLISHED with sharedFac at Monday P1
    const ecePublished = await Timetable.create({
      status: 'PUBLISHED',
      version: 1,
      academicContext: { semesterId: sem._id, departmentId: eceDept._id, divisionIds: [eceDiv._id] },
      entries: [
        {
          sessionId: eceSub.sessions[0]._id,
          subjectId: eceSub.subject._id,
          facultyId: sharedFac._id,
          resourceId: room1._id,
          divisionId: eceDiv._id,
          day: 'Monday',
          startPeriodId: 'P1',
          periodIds: ['P1'],
        },
      ],
    });

    // CSE draft wants Monday P1 with sharedFac -> clashes with ECE published!
    const cseDraft = await Timetable.create({
      status: 'DRAFT',
      version: 1,
      academicContext: { semesterId: sem._id, departmentId: cseDept._id, divisionIds: [cseDiv._id] },
      entries: [
        {
          sessionId: cseSub.sessions[0]._id,
          subjectId: cseSub.subject._id,
          facultyId: sharedFac._id,
          resourceId: room2._id,
          divisionId: cseDiv._id,
          day: 'Monday',
          startPeriodId: 'P1',
          periodIds: ['P1'],
        },
      ],
    });

    const impactRes = await request(app)
      .post('/api/scheduler/impact')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ timetableId: cseDraft._id.toString() });

    expect(impactRes.statusCode).toBe(200);
    expect(impactRes.body.hasImpact).toBe(true);
    expect(impactRes.body.status).toBe('PENDING_HOD_APPROVALS');
    expect(impactRes.body.affectedTimetables).toHaveLength(1);
    expect(impactRes.body.affectedTimetables[0].movedSessions).toHaveLength(1);
    const reportId = impactRes.body._id;

    // Cannot apply before ECE HOD approves
    const earlyApply = await request(app)
      .post(`/api/scheduler/impact/${reportId}/apply`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(earlyApply.statusCode).toBe(400);
    expect(earlyApply.body.error.code).toBe('PENDING_HOD_APPROVALS');

    // CSE HOD cannot approve ECE's affected timetable
    const wrongHodApprove = await request(app)
      .post(`/api/scheduler/impact/${reportId}/approve`)
      .set('Authorization', `Bearer ${cseHodToken}`)
      .send({});
    expect(wrongHodApprove.statusCode).toBe(403);

    // ECE HOD approves
    const eceApprove = await request(app)
      .post(`/api/scheduler/impact/${reportId}/approve`)
      .set('Authorization', `Bearer ${eceHodToken}`)
      .send({});
    expect(eceApprove.statusCode).toBe(200);
    expect(eceApprove.body.status).toBe('READY_TO_APPLY');

    // Admin applies -> creates DRAFT v2 for ECE without mutating v1 PUBLISHED
    const applyRes = await request(app)
      .post(`/api/scheduler/impact/${reportId}/apply`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(applyRes.statusCode).toBe(200);
    expect(applyRes.body.createdDrafts).toHaveLength(1);
    const createdEceDraft = applyRes.body.createdDrafts[0];
    expect(createdEceDraft.version).toBe(2);
    expect(createdEceDraft.status).toBe('DRAFT');
    expect(createdEceDraft.impactChainDepth).toBe(1);

    const stillPublished = await Timetable.findById(ecePublished._id).lean();
    expect(stillPublished.status).toBe('PUBLISHED');
    expect(stillPublished.entries[0].startPeriodId).toBe('P1');

    // Cascade depth guard rejects running impact on a depth-1 impact draft
    const cascadeRes = await request(app)
      .post('/api/scheduler/impact')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ timetableId: createdEceDraft._id.toString() });
    expect(cascadeRes.statusCode).toBe(400);
    expect(cascadeRes.body.error.code).toBe('CASCADE_DEPTH_EXCEEDED');
  }, 30000);

  it('supports admin-only one-click rollback from PUBLISHED to ARCHIVED version', async () => {
    const archivedV1 = await Timetable.create({
      status: 'ARCHIVED',
      version: 1,
      academicContext: { semesterId: sem._id, departmentId: cseDept._id, divisionIds: [cseDiv._id] },
      entries: [],
    });
    const publishedV2 = await Timetable.create({
      status: 'PUBLISHED',
      version: 2,
      sourceTimetableId: archivedV1._id,
      sourceVersion: 1,
      academicContext: { semesterId: sem._id, departmentId: cseDept._id, divisionIds: [cseDiv._id] },
      entries: [],
    });

    // HOD cannot rollback
    const hodRollback = await request(app)
      .post(`/api/scheduler/timetables/${publishedV2._id}/rollback`)
      .set('Authorization', `Bearer ${cseHodToken}`);
    expect(hodRollback.statusCode).toBe(403);

    // Admin rolls back -> creates v3 PUBLISHED from v1 ARCHIVED and archives v2
    const adminRollback = await request(app)
      .post(`/api/scheduler/timetables/${publishedV2._id}/rollback`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminRollback.statusCode).toBe(200);
    expect(adminRollback.body.status).toBe('PUBLISHED');
    expect(adminRollback.body.version).toBe(3);

    const oldV2 = await Timetable.findById(publishedV2._id).lean();
    expect(oldV2.status).toBe('ARCHIVED');

    const logs = await TimetableAuditLog.find({ timetableId: adminRollback.body._id }).lean();
    expect(logs.some((l) => l.action === 'ROLLBACK')).toBe(true);
  });
});
