const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const app = require('../index');
const { AcademicYear, Semester, Department, Division } = require('../models/AcademicHierarchy');
const { Faculty } = require('../models/Faculty');
const ResourceType = require('../models/ResourceType');
const Resource = require('../models/Resource');
const { Subject } = require('../models/Subject');
const Notification = require('../models/Notification');

let mongoServer;
let adminToken;
let cseHodToken;
let eceHodToken;
let cseDept;
let yr;
let sem;
let roomA;
let roomB;
let fac1;
let fac2;
let fac3;
let sub1;
let sub2;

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

  yr = await AcademicYear.create({ name: '2026-27' });
  sem = await Semester.create({ name: 'Sem 5', academicYearId: yr._id });
  cseDept = await Department.create({ name: 'Computer Science', code: 'CSE' });
  await Department.create({ name: 'Electronics', code: 'ECE' });
  const cseDiv = await Division.create({ name: 'CSE Div A', year: '3rd Year', departmentId: cseDept._id, semesterId: sem._id });

  fac1 = await Faculty.create({ name: 'Prof Alpha', employeeId: 'F1', departmentId: cseDept._id });
  fac2 = await Faculty.create({ name: 'Prof Beta', employeeId: 'F2', departmentId: cseDept._id });
  fac3 = await Faculty.create({ name: 'Prof Gamma', employeeId: 'F3', departmentId: cseDept._id });

  const rtRoom = await ResourceType.create({ name: 'Exam Hall' });
  roomA = await Resource.create({
    name: 'Hall A',
    code: 'HA',
    resourceTypeId: rtRoom._id,
    resourceCategory: 'ROOM',
    capacity: 60,
    examSeatingCapacity: 40,
  });
  roomB = await Resource.create({
    name: 'Hall B',
    code: 'HB',
    resourceTypeId: rtRoom._id,
    resourceCategory: 'ROOM',
    capacity: 60,
    examSeatingCapacity: 40,
  });

  sub1 = await Subject.create({
    name: 'Algorithms',
    code: 'CS301',
    departmentId: cseDept._id,
    semesterId: sem._id,
    divisionId: cseDiv._id,
    type: 'THEORY',
    requiredPeriodsPerWeek: 3,
    year: '3rd Year',
    eligibleFacultyIds: [fac1._id],
  });
  sub2 = await Subject.create({
    name: 'Databases',
    code: 'CS302',
    departmentId: cseDept._id,
    semesterId: sem._id,
    divisionId: cseDiv._id,
    type: 'THEORY',
    requiredPeriodsPerWeek: 3,
    year: '3rd Year',
    eligibleFacultyIds: [fac2._id],
  });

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

describe('Phase H: Exam Timetable API & Solver Integration', () => {
  it('saves exam setup, parses AI rules, runs precheck, solves async via Python exam_solver, approves (HOD scoped), publishes & exports', async () => {
    const sumRes = await request(app)
      .get(`/api/exam/setup-summary?academicYearId=${yr._id}&semesterId=${sem._id}&departmentId=${cseDept._id}&years=3rd%20Year`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(sumRes.statusCode).toBe(200);
    expect(sumRes.body.subjects).toHaveLength(2);

    // AI rule parsing
    const ruleRes = await request(app)
      .post('/api/exam/rules/ai-parse')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ prompt: 'At least 1 gap day between exams' });
    expect(ruleRes.statusCode).toBe(200);
    expect(ruleRes.body.rule.code).toBe('MIN_GAP_DAYS');
    expect(ruleRes.body.rule.supportedBySolver).toBe(true);

    // Save setup with short dates first to verify precheck blocks
    const badCfgRes = await request(app)
      .post('/api/exam/configs')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: yr._id,
        semesterId: sem._id,
        departmentId: cseDept._id,
        years: ['3rd Year'],
        startDate: '2026-05-01',
        endDate: '2026-05-01',
        slots: [{ id: 'MORN', name: 'Morning', startTime: '09:30', endTime: '12:30' }],
        roomIds: [roomA._id, roomB._id],
        invigilatorPoolIds: [fac1._id, fac2._id, fac3._id],
        minGapDaysBetweenExams: 1,
        exams: [
          { subjectId: sub1._id, year: '3rd Year', studentCount: 70 },
          { subjectId: sub2._id, year: '3rd Year', studentCount: 40 },
        ],
      });
    expect(badCfgRes.statusCode).toBe(201);
    const badPre = await request(app)
      .post('/api/exam/precheck')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ configId: badCfgRes.body.config._id });
    expect(badPre.statusCode).toBe(200);
    expect(badPre.body.canGenerate).toBe(false);

    // Fix dates & include AI rule
    const goodCfgRes = await request(app)
      .post('/api/exam/configs')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        configId: badCfgRes.body.config._id,
        academicYearId: yr._id,
        semesterId: sem._id,
        departmentId: cseDept._id,
        years: ['3rd Year'],
        startDate: '2026-05-01',
        endDate: '2026-05-05',
        slots: [{ id: 'MORN', name: 'Morning', startTime: '09:30', endTime: '12:30' }],
        roomIds: [roomA._id, roomB._id],
        invigilatorPoolIds: [fac1._id, fac2._id, fac3._id],
        minGapDaysBetweenExams: 1,
        rules: [ruleRes.body.rule],
        exams: [
          { subjectId: sub1._id, year: '3rd Year', studentCount: 70 },
          { subjectId: sub2._id, year: '3rd Year', studentCount: 40 },
        ],
      });
    expect(goodCfgRes.statusCode).toBe(201);

    const goodPre = await request(app)
      .post('/api/exam/precheck')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ configId: goodCfgRes.body.config._id });
    expect(goodPre.body.canGenerate).toBe(true);

    // Generate async job
    const jobStart = await request(app)
      .post('/api/exam/jobs')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ configId: goodCfgRes.body.config._id });
    expect(jobStart.statusCode).toBe(202);

    let examTtId;
    for (let i = 0; i < 30; i += 1) {
      await new Promise((r) => setTimeout(r, 250));
      const st = await request(app)
        .get(`/api/scheduler/jobs/${jobStart.body.jobId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      if (st.body.status === 'COMPLETED') {
        examTtId = st.body.result.timetableId;
        break;
      }
      if (st.body.status === 'FAILED') {
        throw new Error(`Exam job failed: ${st.body.error}`);
      }
    }
    expect(examTtId).toBeTruthy();

    // Load & verify 2 entries + lock toggle
    const ttRes = await request(app)
      .get(`/api/exam/timetables/${examTtId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(ttRes.statusCode).toBe(200);
    expect(ttRes.body.entries).toHaveLength(2);

    const firstSessionId = ttRes.body.entries[0].examSessionId;
    const lockRes = await request(app)
      .patch(`/api/exam/timetables/${examTtId}/lock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ examSessionId: firstSessionId, locked: true });
    expect(lockRes.statusCode).toBe(200);
    expect(lockRes.body.entries[0].locked).toBe(true);

    // Lifecycle: Request approval -> non-matching HOD blocked (403) -> matching HOD approves -> publish
    const reqApp = await request(app)
      .post(`/api/exam/timetables/${examTtId}/request-approval`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ expectedVersion: lockRes.body.version });
    expect(reqApp.statusCode).toBe(200);

    const wrongHod = await request(app)
      .post(`/api/exam/timetables/${examTtId}/approve`)
      .set('Authorization', `Bearer ${eceHodToken}`)
      .send({ expectedVersion: reqApp.body.version });
    expect(wrongHod.statusCode).toBe(403);

    const rightHod = await request(app)
      .post(`/api/exam/timetables/${examTtId}/approve`)
      .set('Authorization', `Bearer ${cseHodToken}`)
      .send({ expectedVersion: reqApp.body.version });
    expect(rightHod.statusCode).toBe(200);
    expect(rightHod.body.status).toBe('APPROVED');

    const pubRes = await request(app)
      .post(`/api/exam/timetables/${examTtId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ expectedVersion: rightHod.body.version });
    expect(pubRes.statusCode).toBe(200);
    expect(pubRes.body.status).toBe('PUBLISHED');

    const notifs = await Notification.find({ type: 'TIMETABLE_PUBLISHED' });
    expect(notifs.length).toBeGreaterThanOrEqual(1);

    // Exports across all 4 views
    for (const view of ['date', 'year', 'room', 'invigilator']) {
      const csvRes = await request(app)
        .get(`/api/exam/timetables/${examTtId}/export/csv?view=${view}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(csvRes.statusCode).toBe(200);
      expect(csvRes.text).toContain('CS301');

      const pdfRes = await request(app)
        .get(`/api/exam/timetables/${examTtId}/export/pdf?view=${view}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(pdfRes.statusCode).toBe(200);
      expect(pdfRes.headers['content-type']).toContain('application/pdf');
    }
  }, 60000);
});
