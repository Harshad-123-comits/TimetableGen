const request = require('supertest');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const importRouter = require('../routes/import');
const ImportSession = require('../models/ImportSession');
const Timetable = require('../models/Timetable');

jest.mock('../services/visionOcrService', () => ({
  processImage: jest.fn().mockResolvedValue({ sourceType: 'IMAGE', pages: [{ text: 'DBMS Prof. Patil A201' }] }),
  processPdf: jest.fn().mockResolvedValue({ sourceType: 'PDF', pages: [{ text: 'DBMS Prof. Patil A201' }] })
}));

jest.mock('../services/timetableImportGeminiService', () => ({
  generateImportProposal: jest.fn().mockResolvedValue({
    status: 'PROPOSAL',
    days: ['Monday'],
    periods: ['9:00'],
    entries: [{
      day: 'Monday',
      startPeriodReference: { text: '9:00' },
      subjectReference: { text: 'DBMS' },
      facultyReference: { text: 'Patil' },
      roomReference: { text: 'A201' }
    }],
    unresolvedEntities: [],
    warnings: []
  })
}));

jest.mock('../services/entityResolutionService', () => ({
  resolveEntities: jest.fn().mockResolvedValue([
    { type: 'SUBJECT', rawText: 'DBMS', status: 'RESOLVED', resolvedId: '507f1f77bcf86cd799439011' },
    { type: 'FACULTY', rawText: 'Patil', status: 'RESOLVED', resolvedId: '507f1f77bcf86cd799439012' },
    { type: 'RESOURCE', rawText: 'A201', status: 'RESOLVED', resolvedId: '507f1f77bcf86cd799439013' },
    { type: 'DAY', rawText: 'Monday', status: 'RESOLVED', resolvedValue: 'Monday' },
    { type: 'PERIOD', rawText: '9:00', status: 'RESOLVED', resolvedValue: 'P1' }
  ])
}));

jest.mock('../services/schedulerService', () => ({
  buildSchedulerInput: jest.fn().mockResolvedValue({
    sessions: [{
      id: 'S1', // String format as in Node JSON input
      facultyIds: [], // To make find work we need it to match
      subjectId: 'subId',
      divisionIds: ['507f1f77bcf86cd799439014']
    }],
    configuration: {
      days: ['Monday'],
      periods: [{ id: 'P1', startTime: '09:00', endTime: '10:00' }],
      breaks: []
    }
  })
}));

jest.mock('../services/timetableValidator', () => ({
  validateTimetableHardened: jest.fn()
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
app.use('/api/import', importRouter);

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe('Import Route Tests', () => {
  beforeEach(async () => {
    await ImportSession.deleteMany({});
    await Timetable.deleteMany({});
  });

  it('should process image upload and return REVIEW_REQUIRED session', async () => {
    const res = await request(app)
      .post('/api/import/timetable')
      .field('academicContext', JSON.stringify({}))
      .attach('file', Buffer.from('fake image'), 'test.png');
      
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('REVIEW_REQUIRED');
    expect(res.body.sourceType).toBe('IMAGE');
    expect(res.body.entities.length).toBe(5);
  });

  it('should process PDF upload via PDF path', async () => {
    const res = await request(app)
      .post('/api/import/timetable')
      .field('academicContext', JSON.stringify({}))
      .attach('file', Buffer.from('fake pdf'), { filename: 'test.pdf', contentType: 'application/pdf' });
      
    expect(res.statusCode).toBe(200);
    expect(res.body.sourceType).toBe('PDF');
  });

  it('should create draft if all entities resolved and valid', async () => {
    // Setup a session
    const subjId = new mongoose.Types.ObjectId();
    const facId = new mongoose.Types.ObjectId();
    const sessionId = new mongoose.Types.ObjectId();

    // override mock for schedulerService just for this test
    const { buildSchedulerInput } = require('../services/schedulerService');
    buildSchedulerInput.mockResolvedValueOnce({
      sessions: [{
        id: sessionId.toString(),
        facultyIds: [facId.toString()],
        subjectId: subjId.toString(),
        divisionIds: [new mongoose.Types.ObjectId().toString()]
      }],
      configuration: { days: ['Monday'], periods: [{ id: 'P1', startTime: '09:00', endTime: '10:00' }], breaks: [] }
    });

    const session = new ImportSession({
      status: 'REVIEW_REQUIRED',
      academicContext: {},
      geminiProposal: {
        entries: [{
          day: 'Monday',
          startPeriodReference: { text: '9:00' },
          subjectReference: { text: 'DBMS' },
          facultyReference: { text: 'Patil' },
          roomReference: { text: 'A201' }
        }]
      },
      entities: [
        { type: 'SUBJECT', rawText: 'DBMS', status: 'RESOLVED', resolvedId: subjId },
        { type: 'FACULTY', rawText: 'Patil', status: 'RESOLVED', resolvedId: facId },
        { type: 'RESOURCE', rawText: 'A201', status: 'RESOLVED', resolvedId: new mongoose.Types.ObjectId() },
        { type: 'DAY', rawText: 'Monday', status: 'RESOLVED', resolvedValue: 'Monday' },
        { type: 'PERIOD', rawText: '9:00', status: 'RESOLVED', resolvedValue: 'P1' }
      ]
    });
    await session.save();

    const res = await request(app).post(`/api/import/timetable/${session._id}/create-draft`);
    console.log(res.body);
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('DRAFT');

    const updatedSession = await ImportSession.findById(session._id);
    expect(updatedSession.status).toBe('IMPORTED');
    expect(updatedSession.createdTimetableId.toString()).toBe(res.body._id.toString());
  });

  it('should reject draft creation if entities are unresolved', async () => {
    const session = new ImportSession({
      status: 'REVIEW_REQUIRED',
      academicContext: {},
      geminiProposal: { entries: [] },
      entities: [
        { type: 'SUBJECT', rawText: 'DBMS', status: 'UNRESOLVED' }
      ]
    });
    await session.save();

    const res = await request(app).post(`/api/import/timetable/${session._id}/create-draft`);
    expect(res.statusCode).toBe(400);
    expect(res.body.message).toContain('All entities must be resolved before import');
  });
});
