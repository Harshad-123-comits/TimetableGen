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
const { seedInitialAdmin } = require('../scripts/seedAdmin');

let mongoServer;
let adminToken;
let facToken;
let cseDept;
let sem;
let divA;
let fac1;
let room1;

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
    workingDays: ['Monday'],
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
  await Department.create({ name: 'Electronics', code: 'ECE' });
  divA = await Division.create({ name: 'Div A', departmentId: cseDept._id, semesterId: sem._id });

  fac1 = await Faculty.create({ name: 'Dr. Sharma', employeeId: 'E1', departmentId: cseDept._id });
  await FacultyAvailability.create({
    facultyId: fac1._id,
    schedule: [{ day: 'Monday', availablePeriods: ['P1'] }],
  });

  const rtRoom = await ResourceType.create({ name: 'Classroom' });
  room1 = await Resource.create({
    name: 'Room 101',
    code: 'R101',
    resourceTypeId: rtRoom._id,
    resourceCategory: 'ROOM',
    capacity: 60,
  });

  await seedInitialAdmin({
    name: 'Admin',
    email: 'admin@test.edu',
    password: 'Password123!',
  });
  const adminReg = await request(app).post('/api/auth/login').send({
    email: 'admin@test.edu',
    password: 'Password123!',
  });
  adminToken = adminReg.body.token;

  const facRes = await request(app)
    .post('/api/auth/register')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      name: 'Dr. Sharma',
      email: 'sharma@test.edu',
      password: 'Password123!',
      role: 'FACULTY',
      department: 'CSE',
      facultyId: fac1._id.toString(),
    });
  facToken = facRes.body.token;
});

describe('Phase E: Simplified Validation, Publish Notifications & Faculty My Timetable', () => {
  it('validates & publishes directly as ADMIN, notifies affected faculty, and serves faculty my-timetable', async () => {
    const { subject, sessions } = await SessionGenerationService.generateSessionsForSubject({
      name: 'OS',
      code: 'CS501',
      departmentId: cseDept._id,
      semesterId: sem._id,
      divisionId: divA._id,
      type: 'THEORY',
      requiredPeriodsPerWeek: 1,
      periodsPerSession: 1,
      eligibleFacultyIds: [fac1._id],
    });

    const draft = await Timetable.create({
      status: 'DRAFT',
      version: 1,
      academicContext: { semesterId: sem._id, departmentId: cseDept._id, divisionIds: [divA._id] },
      entries: [
        {
          sessionId: sessions[0]._id,
          subjectId: subject._id,
          facultyId: fac1._id,
          resourceId: room1._id,
          divisionId: divA._id,
          day: 'Monday',
          startPeriodId: 'P1',
          periodIds: ['P1'],
        },
      ],
    });

    // Faculty cannot publish
    const facPublishForbidden = await request(app)
      .post(`/api/scheduler/timetables/${draft._id}/publish`)
      .set('Authorization', `Bearer ${facToken}`)
      .send({ expectedVersion: 1 });
    expect(facPublishForbidden.statusCode).toBe(403);

    // Final validation transitions DRAFT -> VALIDATED
    const validated = await request(app)
      .post(`/api/scheduler/timetables/${draft._id}/validate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ expectedVersion: draft.version });
    expect(validated.statusCode).toBe(200);
    expect(validated.body.isValid).toBe(true);
    expect(validated.body.timetable.status).toBe('VALIDATED');

    // Admin publishes directly with expectedVersion
    const published = await request(app)
      .post(`/api/scheduler/timetables/${draft._id}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ expectedVersion: validated.body.timetable.version });
    expect(published.statusCode).toBe(200);
    expect(published.body.status).toBe('PUBLISHED');

    await new Promise((r) => setTimeout(r, 80));

    // Faculty receives TIMETABLE_PUBLISHED notification & can mark it read
    const facNotifs = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${facToken}`);
    expect(facNotifs.statusCode).toBe(200);
    expect(facNotifs.body.unreadCount).toBe(1);
    expect(facNotifs.body.items[0].type).toBe('TIMETABLE_PUBLISHED');

    const markOne = await request(app)
      .patch(`/api/notifications/${facNotifs.body.items[0]._id}/read`)
      .set('Authorization', `Bearer ${facToken}`);
    expect(markOne.statusCode).toBe(200);
    expect(markOne.body.read).toBe(true);

    // Faculty My Timetable returns published entry
    const myTt = await request(app)
      .get('/api/scheduler/my-timetable')
      .set('Authorization', `Bearer ${facToken}`);
    expect(myTt.statusCode).toBe(200);
    expect(myTt.body.entries).toHaveLength(1);
    expect(myTt.body.faculty.name).toBe('Dr. Sharma');
  });
});
