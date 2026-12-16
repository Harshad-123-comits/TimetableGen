const request = require('supertest');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const schedulerRouter = require('../routes/scheduler');
const schedulerService = require('../services/schedulerService');
const Timetable = require('../models/Timetable');

// Mock buildSchedulerInput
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

// Set up mock app
const app = express();
app.use(express.json());
app.use('/api/scheduler', schedulerRouter);

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  const mongoUri = mongoServer.getUri();
  await mongoose.connect(mongoUri);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

const mockContext = {
  academicYearId: new mongoose.Types.ObjectId().toString(),
  semesterId: new mongoose.Types.ObjectId().toString(),
  departmentId: new mongoose.Types.ObjectId().toString(),
  divisionIds: [new mongoose.Types.ObjectId().toString()]
};

const createMockSchedulerInput = () => ({
  configuration: {
      days: ["Monday", "Tuesday"],
      periods: [
          { id: "P1", name: "Period 1", startTime: "08:00", endTime: "09:00", durationMinutes: 60 },
          { id: "P2", name: "Period 2", startTime: "09:00", endTime: "10:00", durationMinutes: 60 }
      ],
      breaks: []
  },
  faculty: [
      {
          id: new mongoose.Types.ObjectId().toString(), name: "Prof A", departmentId: "D1",
          availability: [
              { day: "Monday", availablePeriods: ["P1", "P2"] }
          ]
      }
  ],
  divisions: [{ id: mockContext.divisionIds[0], name: "Division 1" }],
  batches: [],
  resources: [
      {
          id: new mongoose.Types.ObjectId().toString(), name: "Room 1", resourceTypeId: "CLASS", resourceCategory: "ROOM", capacity: 60,
          availability: []
      }
  ],
  sessions: [],
  constraints: []
});

describe('Scheduler API Integration Tests', () => {
  
  it('should return error for invalid academic context', async () => {
    const res = await request(app)
      .post('/api/scheduler/generate')
      .send({ semesterId: '123' }); // missing divisionIds
      
    expect(res.statusCode).toBe(400);
    expect(res.body.status).toBe('ERROR');
    expect(res.body.diagnostics[0].code).toBe('INVALID_ACADEMIC_CONTEXT');
  });

  it('should generate valid timetable successfully', async () => {
    const input = createMockSchedulerInput();
    input.sessions.push({
      id: new mongoose.Types.ObjectId().toString(),
      subjectId: new mongoose.Types.ObjectId().toString(),
      divisionId: mockContext.divisionIds[0],
      sessionIndex: 1, type: "LECTURE", durationPeriods: 1,
      eligibleFacultyIds: [input.faculty[0].id],
      resourceRequirement: { minimumCapacity: 60 }
    });
    
    schedulerService.buildSchedulerInput.mockResolvedValueOnce(input);

    const res = await request(app)
      .post('/api/scheduler/generate')
      .send(mockContext);
      
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('OPTIMAL');
    expect(res.body.timetable.length).toBe(1);
    expect(res.body.timetableId).toBeDefined(); // Persistence successful

    const saved = await Timetable.findById(res.body.timetableId);
    expect(saved.createdBy.toString()).toBe('507f1f77bcf86cd799439011');
  }, 10000); // increase timeout for python process

  it('should handle INFEASIBLE generation', async () => {
    const input = createMockSchedulerInput();
    input.sessions.push({
      id: new mongoose.Types.ObjectId().toString(),
      subjectId: new mongoose.Types.ObjectId().toString(),
      divisionId: mockContext.divisionIds[0],
      sessionIndex: 1, type: "LECTURE", durationPeriods: 1,
      eligibleFacultyIds: [input.faculty[0].id],
      resourceRequirement: { minimumCapacity: 999 } // Impossible capacity
    });
    
    schedulerService.buildSchedulerInput.mockResolvedValueOnce(input);

    const res = await request(app)
      .post('/api/scheduler/generate')
      .send(mockContext);
      
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('INFEASIBLE');
    expect(res.body.timetableId).toBeUndefined(); // Not persisted
  }, 10000);

});
