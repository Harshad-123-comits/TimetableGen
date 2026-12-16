const request = require('supertest');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const exportRouter = require('../routes/export');
const Timetable = require('../models/Timetable');
const CollegeConfig = require('../models/CollegeConfig');

// We don't want to actually download/stream standard files to disk in tests, supertest handles the stream.
// Just need to ensure headers and 200 OK.

jest.mock('../middleware/authMiddleware', () => ({
  protect: (req, res, next) => {
    req.user = { _id: '507f1f77bcf86cd799439011', role: 'ADMIN' };
    next();
  },
  authorize: () => (req, res, next) => next()
}));

jest.mock('../services/schedulerService', () => ({
  buildSchedulerInput: jest.fn().mockResolvedValue({
    configuration: {
      days: ['Monday', 'Tuesday'],
      periods: [
        { id: 'P1', name: 'Period 1', startTime: '09:00', endTime: '10:00' },
        { id: 'P2', name: 'Period 2', startTime: '10:00', endTime: '10:50' },
        { id: 'P3', name: 'Period 3', startTime: '11:00', endTime: '12:00' }
      ],
      breaks: [],
      workingDays: ['Monday', 'Tuesday']
    },
    faculty: [
      { id: '507f1f77bcf86cd799439011', name: 'Prof. Smith', maxWeeklyHours: 40 }
    ],
    resources: [
      { id: '507f1f77bcf86cd799439012', name: 'Room 101', type: 'CLASSROOM' }
    ],
    subjects: [
      { id: '507f1f77bcf86cd799439013', name: 'Math', code: 'MTH101' }
    ],
    divisions: [
      { id: '507f1f77bcf86cd799439014', name: 'Division A' }
    ],
    sessions: [
      { id: '507f1f77bcf86cd799439015', facultyIds: ['507f1f77bcf86cd799439011'], subjectId: '507f1f77bcf86cd799439013', divisionId: '507f1f77bcf86cd799439014', sessionType: 'Lecture' }
    ]
  })
}));

const app = express();
app.use(express.json());
app.use('/api/export', exportRouter);
app.use('/api/reports', exportRouter);

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe('Export and Analytics API', () => {
  let timetableId;

  beforeEach(async () => {
    await Timetable.deleteMany({});
    const timetable = new Timetable({
      status: 'PUBLISHED',
      version: 1,
      academicContext: {},
      entries: [
        {
          sessionId: '507f1f77bcf86cd799439015',
          subjectId: '507f1f77bcf86cd799439013',
          facultyId: '507f1f77bcf86cd799439011',
          resourceId: '507f1f77bcf86cd799439012',
          divisionId: '507f1f77bcf86cd799439014',
          day: 'Monday',
          startPeriodId: 'P1',
          periodIds: ['P1', 'P2'] // Multi-period session
        }
      ],
      generationMetadata: {
        solverVersion: 'Phase13',
        generationTimestamp: new Date()
      }
    });
    await timetable.save();
    timetableId = timetable._id;
  });

  it('should export CSV with correct headers', async () => {
    const res = await request(app).get(`/api/export/timetable/${timetableId}/csv`);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    // Check if CSV contains the faculty name (Prof. Smith) and subject
    expect(res.text).toContain('Prof. Smith');
    expect(res.text).toContain('Math');
    // Verify multi-period times (P1 to P2 => 09:00 to 10:50)
    expect(res.text).toContain('09:00');
    expect(res.text).toContain('10:50');
  });

  it('should export PDF with correct headers', async () => {
    const res = await request(app).get(`/api/export/timetable/${timetableId}/pdf`);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    // For PDF, we just check if response has some binary data (not empty)
    expect(res.body.length).toBeGreaterThan(0);
  });

  it('should calculate analytics with exact period durations', async () => {
    const res = await request(app).get(`/api/reports/timetable/${timetableId}/analytics`);
    expect(res.statusCode).toBe(200);
    
    // Total teaching hours: P1 (60 mins) + P2 (50 mins) = 110 mins = 1.833 hours
    const { facultyWorkload, resourceUtilization } = res.body;
    
    const smith = facultyWorkload.find(f => f.facultyId === '507f1f77bcf86cd799439011');
    expect(smith.sessionCount).toBe(1);
    expect(smith.teachingMinutes).toBe(110);
    expect(smith.teachingHours).toBeCloseTo(110 / 60, 2);

    const room = resourceUtilization.find(r => r.resourceId === '507f1f77bcf86cd799439012');
    expect(room.occupiedPeriods).toBe(2);
    // Total periods = 2 days * 3 periods = 6
    expect(room.availablePeriods).toBe(6);
    expect(room.utilizationPercentage).toBeCloseTo((2/6) * 100, 2);
  });
});
