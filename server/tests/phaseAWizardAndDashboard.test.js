const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const app = require('../index');
const { AcademicYear, Semester, Department, Division } = require('../models/AcademicHierarchy');
const Timetable = require('../models/Timetable');

let mongoServer;
let adminToken;
let hodToken;
let facultyToken;
let cseDept;
let eceDept;
let sem1;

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

  const yr = await AcademicYear.create({ name: '2026-27' });
  sem1 = await Semester.create({ name: 'Sem 1', academicYearId: yr._id });
  cseDept = await Department.create({ name: 'Computer Science', code: 'CSE' });
  eceDept = await Department.create({ name: 'Electronics', code: 'ECE' });

  const adminReg = await request(app).post('/api/auth/register').send({
    name: 'Admin',
    email: 'admin@test.edu',
    password: 'Password123!',
  });
  adminToken = adminReg.body.token;

  const hodRes = await request(app)
    .post('/api/auth/register')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      name: 'CSE HOD',
      email: 'hod@test.edu',
      password: 'Password123!',
      role: 'HOD',
      department: 'CSE',
    });
  hodToken = hodRes.body.token;

  const facRes = await request(app)
    .post('/api/auth/register')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      name: 'Faculty User',
      email: 'fac@test.edu',
      password: 'Password123!',
      role: 'FACULTY',
      department: 'CSE',
    });
  facultyToken = facRes.body.token;
});

describe('Phase A: WizardSession persistence, Division year, and Dashboard summary', () => {
  it('persists, resumes, isolates by user, and resets WizardSession', async () => {
    const saveRes = await request(app)
      .put('/api/wizard-sessions/WEEKLY')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        currentStep: 3,
        context: { departmentId: cseDept._id.toString(), divisionIds: ['d1'] },
        stepData: { note: 'Step 3 constraints' },
      });

    expect(saveRes.statusCode).toBe(200);
    expect(saveRes.body.type).toBe('WEEKLY');
    expect(saveRes.body.currentStep).toBe(3);
    expect(saveRes.body.context.departmentId).toBe(cseDept._id.toString());

    const byType = await request(app)
      .get('/api/wizard-sessions?type=WEEKLY')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(byType.statusCode).toBe(200);
    expect(byType.body._id).toBe(saveRes.body._id);

    const byId = await request(app)
      .get(`/api/wizard-sessions/${saveRes.body._id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(byId.statusCode).toBe(200);
    expect(byId.body.stepData.note).toBe('Step 3 constraints');

    // Another user cannot read admin's WizardSession
    const otherRes = await request(app)
      .get(`/api/wizard-sessions/${saveRes.body._id}`)
      .set('Authorization', `Bearer ${hodToken}`);
    expect(otherRes.statusCode).toBe(404);

    // FACULTY cannot access wizard sessions
    const facRes = await request(app)
      .get('/api/wizard-sessions?type=WEEKLY')
      .set('Authorization', `Bearer ${facultyToken}`);
    expect(facRes.statusCode).toBe(403);

    // Delete resets session
    const delRes = await request(app)
      .delete('/api/wizard-sessions/WEEKLY')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.statusCode).toBe(200);

    const afterDel = await request(app)
      .get('/api/wizard-sessions?type=WEEKLY')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(afterDel.body).toBeNull();
  });

  it('stores optional year field on Division', async () => {
    const res = await request(app)
      .post('/api/academic/divisions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Division A',
        year: '3rd Year',
        departmentId: cseDept._id.toString(),
        semesterId: sem1._id.toString(),
      });
    expect(res.statusCode).toBe(201);
    expect(res.body.year).toBe('3rd Year');

    const divDoc = await Division.findById(res.body._id).lean();
    expect(divDoc.year).toBe('3rd Year');
  });

  it('returns department-scoped pendingApprovals, myDrafts, and latestPublished in dashboard summary', async () => {
    await Timetable.create([
      {
        status: 'APPROVAL_REQUESTED',
        version: 1,
        academicContext: { departmentId: cseDept._id, semesterId: sem1._id, divisionIds: [] },
        entries: [],
      },
      {
        status: 'APPROVAL_REQUESTED',
        version: 1,
        academicContext: { departmentId: eceDept._id, semesterId: sem1._id, divisionIds: [] },
        entries: [],
      },
      {
        status: 'PUBLISHED',
        version: 1,
        academicContext: { departmentId: cseDept._id, semesterId: sem1._id, divisionIds: [] },
        entries: [],
      },
    ]);

    const hodSummary = await request(app)
      .get('/api/dashboard/summary')
      .set('Authorization', `Bearer ${hodToken}`);
    expect(hodSummary.statusCode).toBe(200);
    expect(hodSummary.body.pendingApprovals).toHaveLength(1);
    expect(hodSummary.body.pendingApprovals[0].academicContext.departmentId.code).toBe('CSE');
    expect(hodSummary.body.latestPublished).toHaveLength(1);

    const adminSummary = await request(app)
      .get('/api/dashboard/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminSummary.statusCode).toBe(200);
    expect(adminSummary.body.pendingApprovals).toHaveLength(2);
  });
});
