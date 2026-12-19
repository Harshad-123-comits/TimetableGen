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
const { buildSchedulerInput } = require('../services/schedulerService');
const { seedInitialAdmin } = require('../scripts/seedAdmin');

let mongoServer;
let adminToken;
let dept;
let sem;
let divA;
let divB;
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
    collegeEndTime: '12:00',
    periods: [
      { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60, type: 'TEACHING' },
      { id: 'P2', name: 'P2', startTime: '10:00', endTime: '11:00', durationMinutes: 60, type: 'TEACHING' },
    ],
    breaks: [],
  });

  const yr = await AcademicYear.create({ name: '2026-27' });
  sem = await Semester.create({ name: 'Sem 5', academicYearId: yr._id });
  dept = await Department.create({ name: 'CSE', code: 'CSE' });
  divA = await Division.create({ name: 'Div A', departmentId: dept._id, semesterId: sem._id });
  divB = await Division.create({ name: 'Div B', departmentId: dept._id, semesterId: sem._id });

  fac1 = await Faculty.create({ name: 'Prof Alpha', employeeId: 'EMP01', departmentId: dept._id });
  await FacultyAvailability.create({
    facultyId: fac1._id,
    schedule: [
      { day: 'Monday', availablePeriods: ['P1', 'P2'] },
      { day: 'Tuesday', availablePeriods: ['P1', 'P2'] },
    ],
  });

  const rtRoom = await ResourceType.create({ name: 'Classroom' });
  room1 = await Resource.create({
    name: 'Room 101',
    code: 'R101',
    resourceTypeId: rtRoom._id,
    resourceCategory: 'ROOM',
    capacity: 60,
  });

  await SessionGenerationService.generateSessionsForSubject({
    name: 'Algorithms',
    code: 'CS301',
    departmentId: dept._id,
    semesterId: sem._id,
    divisionId: divA._id,
    type: 'THEORY',
    requiredPeriodsPerWeek: 1,
    periodsPerSession: 1,
    eligibleFacultyIds: [fac1._id],
  });
});

describe('Phase C: CSV/Manual Import & EXTERNAL_FIXED Occupancy', () => {
  it('downloads CSV template, imports as EXTERNAL_FIXED, blocks edits/publish, and feeds fixedOccupancy', async () => {
    const tplRes = await request(app)
      .get('/api/import/csv-template')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(tplRes.statusCode).toBe(200);
    expect(tplRes.text).toContain('day,startPeriod,subjectCode,facultyEmployeeId,roomCode');

    const csvText = [
      'day,startPeriod,subjectCode,facultyEmployeeId,roomCode,divisionName,batchName',
      'Monday,P1,CS301,EMP01,R101,Div A,',
    ].join('\n');

    const importRes = await request(app)
      .post('/api/import/csv')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicContext: {
          semesterId: sem._id.toString(),
          departmentId: dept._id.toString(),
          divisionIds: [divA._id.toString()],
        },
        csvText,
        asFixed: true,
        sourceLabel: 'External Civil Dept',
      });

    expect(importRes.statusCode).toBe(201);
    expect(importRes.body.status).toBe('EXTERNAL_FIXED');
    expect(importRes.body.isFixed).toBe(true);
    expect(importRes.body.entries).toHaveLength(1);

    const ttId = importRes.body._id;

    // Cannot move, create draft, or publish an EXTERNAL_FIXED timetable
    const moveRes = await request(app)
      .put(`/api/scheduler/timetables/${ttId}/move`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sessionId: importRes.body.entries[0].sessionId,
        targetDay: 'Tuesday',
        targetStartPeriodId: 'P1',
      });
    expect(moveRes.statusCode).toBe(403);
    expect(moveRes.body.message).toBe('FIXED_TIMETABLE_READ_ONLY');

    const draftRes = await request(app)
      .post(`/api/scheduler/timetables/${ttId}/create-draft`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(draftRes.statusCode).toBe(403);

    const pubRes = await request(app)
      .post(`/api/scheduler/timetables/${ttId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ expectedVersion: 1 });
    expect(pubRes.statusCode).toBe(403);

    // Scheduler input for Div B must include Div A's EXTERNAL_FIXED slot in fixedOccupancy
    const schedInput = await buildSchedulerInput({
      semesterId: sem._id.toString(),
      divisionIds: [divB._id.toString()],
    });
    expect(schedInput.fixedOccupancy).toHaveLength(1);
    expect(schedInput.fixedOccupancy[0].day).toBe('Monday');
    expect(schedInput.fixedOccupancy[0].periodIds).toEqual(['P1']);
    expect(schedInput.fixedOccupancy[0].facultyId).toBe(fac1._id.toString());
    expect(schedInput.fixedOccupancy[0].resourceId).toBe(room1._id.toString());
  });
});
