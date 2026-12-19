const request = require('supertest');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const schedulerRouter = require('../routes/scheduler');
const schedulerService = require('../services/schedulerService');
const Timetable = require('../models/Timetable');
const TimetableAuditLog = require('../models/TimetableAuditLog');

jest.mock('../services/schedulerService', () => ({
  buildSchedulerInput: jest.fn()
}));
jest.mock('../services/solverRunner', () => ({
  runSolverChildProcess: jest.fn().mockResolvedValue({ status: 'OPTIMAL', timetable: [] })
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

const mockContext = {
  academicYearId: new mongoose.Types.ObjectId().toString(),
  semesterId: new mongoose.Types.ObjectId().toString(),
  departmentId: new mongoose.Types.ObjectId().toString(),
  divisionIds: [new mongoose.Types.ObjectId().toString()]
};

const mockSchedulerInput = {
  configuration: {
      days: ["Monday", "Tuesday"],
      periods: [{ id: "P1", name: "Period 1", startTime: "08:00", endTime: "09:00" }],
      breaks: []
  },
  faculty: [],
  divisions: [],
  batches: [],
  resources: [],
  sessions: [],
  constraints: []
};

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe('Timetable Lifecycle and Auditing Tests', () => {

  beforeEach(async () => {
    schedulerService.buildSchedulerInput.mockResolvedValue(mockSchedulerInput);
    await Timetable.deleteMany({});
    await TimetableAuditLog.deleteMany({});
  });

  const createTestTimetable = async (status) => {
    const tt = new Timetable({
      status: status,
      version: 1,
      academicContext: mockContext,
      entries: []
    });
    return await tt.save();
  };

  it('should validate DRAFT -> VALIDATED and create audit', async () => {
    const tt = await createTestTimetable('DRAFT');
    const res = await request(app)
      .post(`/api/scheduler/timetables/${tt._id}/validate`)
      .send({ expectedVersion: tt.version });
    expect(res.statusCode).toBe(200);
    expect(res.body.isValid).toBe(true);
    expect(res.body.timetable.status).toBe('VALIDATED');

    const logs = await TimetableAuditLog.find({ timetableId: tt._id });
    expect(logs.length).toBe(1);
    expect(logs[0].action).toBe('VALIDATED');
  });

  it('should transition VALIDATED -> PUBLISHED and archive previous', async () => {
    const oldPublished = await createTestTimetable('PUBLISHED');
    const tt = await createTestTimetable('VALIDATED');

    const res = await request(app)
      .post(`/api/scheduler/timetables/${tt._id}/publish`)
      .send({ expectedVersion: tt.version });

    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('PUBLISHED');

    const archivedOld = await Timetable.findById(oldPublished._id);
    expect(archivedOld.status).toBe('ARCHIVED');

    const logs = await TimetableAuditLog.find({ action: 'ARCHIVED' });
    expect(logs.length).toBe(1);
  });

  it('should require expectedVersion and prevent invalid publish transitions', async () => {
    const draft = await createTestTimetable('DRAFT');
    const missingVer = await request(app).post(`/api/scheduler/timetables/${draft._id}/publish`).send({});
    expect(missingVer.statusCode).toBe(400);

    const archived = await createTestTimetable('ARCHIVED');
    const res = await request(app)
      .post(`/api/scheduler/timetables/${archived._id}/publish`)
      .send({ expectedVersion: archived.version });
    expect(res.statusCode).toBe(400);
  });

  it('should create draft from PUBLISHED', async () => {
    const tt = await createTestTimetable('PUBLISHED');
    const res = await request(app).post(`/api/scheduler/timetables/${tt._id}/create-draft`);
    
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('DRAFT');
    expect(res.body.version).toBe(2);
    expect(res.body.sourceTimetableId).toBe(tt._id.toString());
  });

});
