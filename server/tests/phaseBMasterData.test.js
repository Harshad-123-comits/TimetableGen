const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const app = require('../index');
const CollegeConfig = require('../models/CollegeConfig');
const { AcademicYear, Semester, Department, Division } = require('../models/AcademicHierarchy');
const { Faculty, FacultyAvailability } = require('../models/Faculty');
const ResourceType = require('../models/ResourceType');
const Resource = require('../models/Resource');
const { Subject, TeachingSession } = require('../models/Subject');
const Timetable = require('../models/Timetable');
const { seedInitialAdmin } = require('../scripts/seedAdmin');

let mongoServer;
let adminToken;
let dept;
let sem;
let divA;
let fac1;
let rtRoom;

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
    workingDays: ['Monday', 'Saturday'],
    collegeStartTime: '09:00',
    collegeEndTime: '16:00',
    periods: [
      { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60, type: 'TEACHING' },
      { id: 'P2', name: 'P2', startTime: '10:00', endTime: '11:00', durationMinutes: 60, type: 'TEACHING' },
    ],
    breaks: [],
    daySchedules: [{ day: 'Saturday', enabledPeriodIds: ['P1'] }],
  });

  const yr = await AcademicYear.create({ name: '2026-27' });
  sem = await Semester.create({ name: 'Sem 5', academicYearId: yr._id });
  dept = await Department.create({ name: 'CSE', code: 'CSE' });
  divA = await Division.create({ name: 'Div A', year: '3rd Year', departmentId: dept._id, semesterId: sem._id });
  fac1 = await Faculty.create({ name: 'Prof Alpha', employeeId: 'E1', departmentId: dept._id });
  rtRoom = await ResourceType.create({ name: 'Classroom' });
  await Resource.create({
    name: 'Room 101',
    code: 'R101',
    resourceTypeId: rtRoom._id,
    resourceCategory: 'ROOM',
    capacity: 60,
  });
});

describe('Phase B: Master Data Setup Status & Safe Session Regeneration', () => {
  it('GET /api/setup/status reports specific warnings & incomplete items accurately', async () => {
    // Practical subject on divA without batches, and fac1 without availability
    await Subject.create({
      name: 'OS Lab',
      code: 'CS501L',
      departmentId: dept._id,
      semesterId: sem._id,
      divisionId: divA._id,
      type: 'PRACTICAL',
      requiredPeriodsPerWeek: 2,
      periodsPerSession: 2,
      eligibleFacultyIds: [fac1._id],
    });

    const res = await request(app)
      .get('/api/setup/status')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.items).toHaveLength(7);
    expect(res.body.problems.some((p) => p.message.includes('no batches but has practicals'))).toBe(true);
    expect(res.body.problems.some((p) => p.message.includes('no weekly availability'))).toBe(true);

    const acadItem = res.body.items.find((i) => i.key === 'academicStructure');
    expect(acadItem.status).toBe('warnings');
  });

  it('blocks structural subject updates/deletes when used in a PUBLISHED timetable and preserves sessionIds on metadata edits', async () => {
    const createRes = await request(app)
      .post('/api/subject')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Algorithms',
        code: 'CS301',
        departmentId: dept._id.toString(),
        semesterId: sem._id.toString(),
        divisionId: divA._id.toString(),
        type: 'THEORY',
        requiredPeriodsPerWeek: 2,
        periodsPerSession: 1,
        requiredResourceTypeId: rtRoom._id.toString(),
        minimumCapacity: 60,
        isElective: true,
        electiveGroup: 'OE1',
        allowCrossDepartmentFaculty: true,
        eligibleFacultyIds: [fac1._id.toString()],
      });

    expect(createRes.statusCode).toBe(201);
    const { subject, sessions } = createRes.body;
    expect(sessions).toHaveLength(2);
    expect(String(sessions[0].requiredResourceTypeId)).toBe(rtRoom._id.toString());
    expect(sessions[0].isElective).toBe(true);
    expect(sessions[0].allowCrossDepartmentFaculty).toBe(true);

    // Publish a timetable referencing one of the sessions
    await Timetable.create({
      status: 'PUBLISHED',
      version: 1,
      academicContext: { departmentId: dept._id, semesterId: sem._id, divisionIds: [divA._id] },
      entries: [
        {
          sessionId: sessions[0]._id,
          subjectId: subject._id,
          facultyId: fac1._id,
          resourceId: (await Resource.findOne())._id,
          divisionId: divA._id,
          day: 'Monday',
          startPeriodId: 'P1',
          periodIds: ['P1'],
        },
      ],
    });

    // Structural change (changing requiredPeriodsPerWeek) must be blocked with 409
    const structuralRes = await request(app)
      .put(`/api/subject/${subject._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        requiredPeriodsPerWeek: 4,
      });
    expect(structuralRes.statusCode).toBe(409);

    // Delete must also be blocked with 409
    const delRes = await request(app)
      .delete(`/api/subject/${subject._id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.statusCode).toBe(409);

    // Non-structural metadata update succeeds and preserves sessionIds
    const metaRes = await request(app)
      .put(`/api/subject/${subject._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Algorithms & Complexity' });
    expect(metaRes.statusCode).toBe(200);
    expect(metaRes.body.preservedExistingSessions).toBe(true);
    const updatedSessions = await TeachingSession.find({ subjectId: subject._id }).lean();
    expect(updatedSessions.map((s) => String(s._id))).toEqual(sessions.map((s) => String(s._id)));
  });

  it('persists daySchedules (short Saturday) in CollegeConfig', async () => {
    await FacultyAvailability.create({
      facultyId: fac1._id,
      schedule: [{ day: 'Monday', availablePeriods: ['P1', 'P2'] }],
    });

    const res = await request(app)
      .put('/api/config')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Updated College',
        workingDays: ['Monday', 'Saturday'],
        collegeStartTime: '09:00',
        collegeEndTime: '16:00',
        periods: [
          { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60, type: 'TEACHING' },
          { id: 'P2', name: 'P2', startTime: '10:00', endTime: '11:00', durationMinutes: 60, type: 'TEACHING' },
        ],
        breaks: [],
        daySchedules: [{ day: 'Saturday', enabledPeriodIds: ['P1'] }],
      });

    expect(res.statusCode).toBe(200);
    expect(res.body.daySchedules).toHaveLength(1);
    expect(res.body.daySchedules[0].day).toBe('Saturday');
    expect(res.body.daySchedules[0].enabledPeriodIds).toEqual(['P1']);
  });
});
