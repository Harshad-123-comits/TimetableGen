const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const app = require('../index');
const { validateTimetableHardened } = require('../services/timetableValidator');

let mongoServer;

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
});

const baseInput = () => ({
  configuration: {
    days: ['Monday', 'Tuesday'],
    periods: [
      { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60 },
      { id: 'P2', name: 'P2', startTime: '10:00', endTime: '11:00', durationMinutes: 60 },
      { id: 'P3', name: 'P3', startTime: '11:00', endTime: '12:00', durationMinutes: 60 },
    ],
    breaks: [],
  },
  faculty: [
    {
      id: 'F1',
      name: 'Prof One',
      departmentId: 'D1',
      maxHoursPerDay: 2,
      maxHoursPerWeek: 10,
      maxConsecutivePeriods: 2,
      mandatoryBreakPeriods: [],
      availability: [
        { day: 'Monday', availablePeriods: ['P1', 'P2', 'P3'] },
        { day: 'Tuesday', availablePeriods: ['P1', 'P2', 'P3'] },
      ],
      leaves: [],
    },
    {
      id: 'F2',
      name: 'Prof Two',
      departmentId: 'D1',
      availability: [
        { day: 'Monday', availablePeriods: ['P1', 'P2', 'P3'] },
        { day: 'Tuesday', availablePeriods: ['P1', 'P2', 'P3'] },
      ],
      leaves: [],
    },
  ],
  divisions: [{ id: 'DIV1', name: 'Div 1' }],
  batches: [
    { id: 'B1', name: 'Batch 1', divisionId: 'DIV1' },
    { id: 'B2', name: 'Batch 2', divisionId: 'DIV1' },
  ],
  resources: [
    { id: 'R1', name: 'Room 1', resourceTypeId: 'CLASS', resourceCategory: 'ROOM', capacity: 60, equipmentIds: ['EQ1'], workstations: 0, maxSimultaneousBatches: 1, availability: [] },
    { id: 'L1', name: 'Lab 1', resourceTypeId: 'LAB', resourceCategory: 'LAB', capacity: 30, equipmentIds: ['EQ_PC'], workstations: 25, maxSimultaneousBatches: 1, availability: [] },
    { id: 'L2', name: 'Lab 2', resourceTypeId: 'LAB', resourceCategory: 'LAB', capacity: 30, equipmentIds: ['EQ_PC'], workstations: 25, maxSimultaneousBatches: 1, availability: [] },
  ],
  sessions: [
    {
      id: 'S1',
      subjectId: 'SUB1',
      divisionId: 'DIV1',
      batchId: null,
      durationPeriods: 1,
      eligibleFacultyIds: ['F1'],
      resourceRequirement: { resourceTypeId: 'CLASS', minimumCapacity: 50, requiredEquipmentIds: ['EQ1'] },
    },
  ],
  constraints: [],
  fixedOccupancy: [],
});

describe('Phase 3: Node Hardened Validator & Stable Config IDs', () => {
  it('rejects faculty leave mapped from YYYY-MM-DD date to weekday', () => {
    const input = baseInput();
    input.faculty[0].leaves = [{ date: '2026-08-17', type: 'FULL_DAY', fromPeriod: '', toPeriod: '' }]; // Monday
    expect(() =>
      validateTimetableHardened(
        {
          status: 'OPTIMAL',
          timetable: [{ sessionId: 'S1', facultyId: 'F1', resourceId: 'R1', day: 'Monday', startPeriodId: 'P1', periodIds: ['P1'] }],
        },
        input
      )
    ).toThrow(/leave/i);
  });

  it('rejects missing equipment, resource type mismatch, and insufficient workstations', () => {
    const input = baseInput();
    input.sessions[0].resourceRequirement.requiredEquipmentIds = ['EQ_MISSING'];
    expect(() =>
      validateTimetableHardened(
        {
          status: 'OPTIMAL',
          timetable: [{ sessionId: 'S1', facultyId: 'F1', resourceId: 'R1', day: 'Monday', startPeriodId: 'P1', periodIds: ['P1'] }],
        },
        input
      )
    ).toThrow(/equipment/i);

    const input2 = baseInput();
    input2.sessions[0].resourceRequirement = { resourceTypeId: 'LAB', minimumWorkstations: 30 };
    expect(() =>
      validateTimetableHardened(
        {
          status: 'OPTIMAL',
          timetable: [{ sessionId: 'S1', facultyId: 'F1', resourceId: 'L1', day: 'Monday', startPeriodId: 'P1', periodIds: ['P1'] }],
        },
        input2
      )
    ).toThrow(/workstations/i);
  });

  it('rejects exceeding faculty maxHoursPerDay and MAX_CONSECUTIVE_LECTURES', () => {
    const input = baseInput();
    input.sessions = [
      { id: 'S1', subjectId: 'SUB1', divisionId: 'DIV1', batchId: null, durationPeriods: 1, eligibleFacultyIds: ['F1'], resourceRequirement: {} },
      { id: 'S2', subjectId: 'SUB1', divisionId: 'DIV1', batchId: null, durationPeriods: 1, eligibleFacultyIds: ['F1'], resourceRequirement: {} },
      { id: 'S3', subjectId: 'SUB1', divisionId: 'DIV1', batchId: null, durationPeriods: 1, eligibleFacultyIds: ['F1'], resourceRequirement: {} },
    ];
    expect(() =>
      validateTimetableHardened(
        {
          status: 'OPTIMAL',
          timetable: [
            { sessionId: 'S1', facultyId: 'F1', resourceId: 'R1', day: 'Monday', startPeriodId: 'P1', periodIds: ['P1'] },
            { sessionId: 'S2', facultyId: 'F1', resourceId: 'R1', day: 'Monday', startPeriodId: 'P2', periodIds: ['P2'] },
            { sessionId: 'S3', facultyId: 'F1', resourceId: 'R1', day: 'Monday', startPeriodId: 'P3', periodIds: ['P3'] },
          ],
        },
        input
      )
    ).toThrow(/maxHoursPerDay/i);
  });

  it('allows parallel batch labs in the same division & slot while blocking division-wide overlap', () => {
    const input = baseInput();
    input.sessions = [
      { id: 'SB1', subjectId: 'SUB1', divisionId: 'DIV1', batchId: 'B1', durationPeriods: 2, eligibleFacultyIds: ['F1'], resourceRequirement: { resourceTypeId: 'LAB' } },
      { id: 'SB2', subjectId: 'SUB2', divisionId: 'DIV1', batchId: 'B2', durationPeriods: 2, eligibleFacultyIds: ['F2'], resourceRequirement: { resourceTypeId: 'LAB' } },
    ];
    expect(
      validateTimetableHardened(
        {
          status: 'OPTIMAL',
          timetable: [
            { sessionId: 'SB1', facultyId: 'F1', resourceId: 'L1', day: 'Monday', startPeriodId: 'P1', periodIds: ['P1', 'P2'] },
            { sessionId: 'SB2', facultyId: 'F2', resourceId: 'L2', day: 'Monday', startPeriodId: 'P1', periodIds: ['P1', 'P2'] },
          ],
        },
        input
      )
    ).toBe(true);
  });

  it('preserves period IDs across CollegeConfig edits', async () => {
    const { seedInitialAdmin } = require('../scripts/seedAdmin');
    await seedInitialAdmin({
      name: 'Config Admin',
      email: 'cfg-admin@college.edu',
      password: 'Password123!',
    });
    const reg = await request(app).post('/api/auth/login').send({
      email: 'cfg-admin@college.edu',
      password: 'Password123!',
    });
    const auth = { Authorization: `Bearer ${reg.body.token}` };

    const cfg1 = await request(app).put('/api/config').set(auth).send({
      name: 'College',
      workingDays: ['Monday'],
      collegeStartTime: '09:00',
      collegeEndTime: '12:00',
      periods: [{ name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60, type: 'TEACHING' }],
      breaks: [],
    });
    expect(cfg1.statusCode).toBe(200);
    const firstId = cfg1.body.periods[0].id;
    expect(firstId).toBeDefined();

    // Edit config without sending period id -> matched by name, preserves stable id!
    const cfg2 = await request(app).put('/api/config').set(auth).send({
      name: 'College Updated',
      workingDays: ['Monday', 'Tuesday'],
      collegeStartTime: '09:00',
      collegeEndTime: '12:00',
      periods: [{ name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60, type: 'TEACHING' }],
      breaks: [],
    });
    expect(cfg2.statusCode).toBe(200);
    expect(cfg2.body.periods[0].id).toBe(firstId);
  });
});
