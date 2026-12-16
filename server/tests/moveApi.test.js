const request = require('supertest');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const schedulerRouter = require('../routes/scheduler');
const schedulerService = require('../services/schedulerService');
const Timetable = require('../models/Timetable');

jest.mock('../services/schedulerService', () => ({
  buildSchedulerInput: jest.fn()
}));

jest.mock('../middleware/authMiddleware', () => ({
  protect: (req, res, next) => {
    req.user = { _id: '507f1f77bcf86cd799439011', role: 'ADMIN' };
    next();
  },
  authorize: () => (req, res, next) => next()
}));

const app = express();
app.use(express.json());
app.use('/api/scheduler', schedulerRouter);

let mongoServer;
let timetableId;

const mockContext = {
  academicYearId: new mongoose.Types.ObjectId().toString(),
  semesterId: new mongoose.Types.ObjectId().toString(),
  departmentId: new mongoose.Types.ObjectId().toString(),
  divisionIds: [new mongoose.Types.ObjectId().toString()]
};

const facultyId = new mongoose.Types.ObjectId().toString();
const resourceId = new mongoose.Types.ObjectId().toString();
const sessionId = new mongoose.Types.ObjectId().toString();

const mockSchedulerInput = {
  configuration: {
      days: ["Monday", "Tuesday"],
      periods: [
          { id: "P1", name: "Period 1", startTime: "08:00", endTime: "09:00" },
          { id: "P2", name: "Period 2", startTime: "09:00", endTime: "10:00" },
          { id: "P3", name: "Period 3", startTime: "10:30", endTime: "11:30" }
      ],
      breaks: [
          { id: "B1", name: "Break", startTime: "10:00", endTime: "10:30" }
      ]
  },
  faculty: [
      {
          id: facultyId, name: "Prof A", departmentId: "D1",
          availability: [
              { day: "Monday", availablePeriods: ["P1", "P2", "P3"] },
              { day: "Tuesday", availablePeriods: ["P1", "P2", "P3"] }
          ],
          leaves: []
      }
  ],
  divisions: [{ id: mockContext.divisionIds[0], name: "Division 1" }],
  batches: [],
  resources: [
      { id: resourceId, name: "Room 1", capacity: 60 }
  ],
  sessions: [
      {
          id: sessionId,
          subjectId: new mongoose.Types.ObjectId().toString(),
          divisionId: mockContext.divisionIds[0],
          durationPeriods: 2,
          eligibleFacultyIds: [facultyId],
          resourceRequirement: { minimumCapacity: 60 }
      }
  ],
  constraints: []
};

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());

  const tt = new Timetable({
    status: 'OPTIMAL',
    version: 1,
    academicContext: mockContext,
    entries: [
      {
        sessionId: sessionId,
        facultyId: facultyId,
        resourceId: resourceId,
        divisionId: mockContext.divisionIds[0],
        day: 'Monday',
        startPeriodId: 'P1',
        periodIds: ['P1', 'P2']
      }
    ]
  });
  await tt.save();
  timetableId = tt._id.toString();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe('Timetable Hardened Validation & Move API', () => {

  beforeEach(() => {
    schedulerService.buildSchedulerInput.mockResolvedValue(mockSchedulerInput);
  });

  it('should validate valid move to empty compatible slot', async () => {
    const res = await request(app)
      .post('/api/scheduler/validate-move')
      .send({
        timetableId,
        sessionId,
        targetDay: 'Tuesday',
        targetStartPeriodId: 'P1'
      });
    console.log(res.body);
    expect(res.statusCode).toBe(200);
    expect(res.body.isValid).toBe(true);
    expect(res.body.preview.periodIds).toEqual(['P1', 'P2']);
  });

  it('should reject move if it crosses a break', async () => {
    const res = await request(app)
      .post('/api/scheduler/validate-move')
      .send({
        timetableId,
        sessionId,
        targetDay: 'Monday',
        targetStartPeriodId: 'P2' // P2 to P3 crosses 10:00-10:30 break
      });
      
    expect(res.statusCode).toBe(200);
    expect(res.body.isValid).toBe(false);
    expect(res.body.diagnostics[0].code).toBe('SESSION_CROSSES_BREAK');
  });

  it('should reject PUT /move if version is stale', async () => {
    const res = await request(app)
      .put(`/api/scheduler/timetables/${timetableId}/move`)
      .send({
        sessionId,
        targetDay: 'Tuesday',
        targetStartPeriodId: 'P1',
        expectedVersion: 99 // Stale
      });
      
    expect(res.statusCode).toBe(409);
    expect(res.body.message).toBe('TIMETABLE_CHANGED');
  });

  it('should persist valid PUT /move and update to DRAFT status', async () => {
    const res = await request(app)
      .put(`/api/scheduler/timetables/${timetableId}/move`)
      .send({
        sessionId,
        targetDay: 'Tuesday',
        targetStartPeriodId: 'P1',
        expectedVersion: 1
      });
      
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('DRAFT');
    expect(res.body.version).toBe(2);
    expect(res.body.entries[0].day).toBe('Tuesday');
  });

});
