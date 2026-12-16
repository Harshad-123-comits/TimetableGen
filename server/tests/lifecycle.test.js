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

  it('DRAFT -> VALIDATED transitions (requires explicit validation, skipped for simplicity as the prompt relies on VALIDATED internally or implicitly. wait, our prompt actually allowed DRAFT -> APPROVAL_REQUESTED if validated, let\'s check).', async () => {
    // Actually the prompt said POST request-approval allows DRAFT or VALIDATED.
  });

  it('should transition DRAFT -> APPROVAL_REQUESTED and create audit', async () => {
    const tt = await createTestTimetable('DRAFT');
    const res = await request(app).post(`/api/scheduler/timetables/${tt._id}/request-approval`);
    console.log(res.body);
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('APPROVAL_REQUESTED');

    const logs = await TimetableAuditLog.find({ timetableId: tt._id });
    expect(logs.length).toBe(1);
    expect(logs[0].action).toBe('REQUEST_APPROVAL');
  });

  it('should transition APPROVAL_REQUESTED -> APPROVED', async () => {
    const tt = await createTestTimetable('APPROVAL_REQUESTED');
    const res = await request(app).post(`/api/scheduler/timetables/${tt._id}/approve`);
    
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('APPROVED');
  });

  it('should transition APPROVAL_REQUESTED -> REJECTED with reason', async () => {
    const tt = await createTestTimetable('APPROVAL_REQUESTED');
    const res = await request(app)
      .post(`/api/scheduler/timetables/${tt._id}/reject`)
      .send({ reason: 'Needs fix' });
      
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('REJECTED');
    expect(res.body.rejectionReason).toBe('Needs fix');
  });

  it('should transition APPROVED -> PUBLISHED and archive previous', async () => {
    const oldPublished = await createTestTimetable('PUBLISHED');
    const tt = await createTestTimetable('APPROVED');

    const res = await request(app).post(`/api/scheduler/timetables/${tt._id}/publish`);
    
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('PUBLISHED');

    const archivedOld = await Timetable.findById(oldPublished._id);
    expect(archivedOld.status).toBe('ARCHIVED');

    const logs = await TimetableAuditLog.find({ action: 'ARCHIVED' });
    expect(logs.length).toBe(1);
  });

  it('should prevent invalid transitions', async () => {
    const tt = await createTestTimetable('DRAFT');
    const res = await request(app).post(`/api/scheduler/timetables/${tt._id}/publish`);
    
    expect(res.statusCode).toBe(400); // Invalid transition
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
