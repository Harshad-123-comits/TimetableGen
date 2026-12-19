const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { generateImportProposal } = require('../services/timetableImportGeminiService');
const { processPdf } = require('../services/visionOcrService');

// Also test full import route with real schedulerService input shape (eligibleFacultyIds, divisionId, multi-period)
jest.mock('../services/visionOcrService', () => {
  const actual = jest.requireActual('../services/visionOcrService');
  return {
    ...actual,
    processImage: jest.fn().mockResolvedValue({
      sourceType: 'IMAGE',
      pages: [{ text: 'DBMS Lab Prof. Patil Lab1 Monday 09:00' }],
    }),
  };
});

const app = require('../index');
const ImportSession = require('../models/ImportSession');
const CollegeConfig = require('../models/CollegeConfig');
const { AcademicYear, Semester, Department, Division } = require('../models/AcademicHierarchy');
const { Faculty, FacultyAvailability } = require('../models/Faculty');
const Resource = require('../models/Resource');
const ResourceType = require('../models/ResourceType');
const SessionGenerationService = require('../services/sessionService');
const { seedInitialAdmin } = require('../scripts/seedAdmin');

let mongoServer;
let adminToken;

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
    name: 'Import Admin',
    email: 'import-admin@college.edu',
    password: 'Password123!',
  });
  const reg = await request(app).post('/api/auth/login').send({
    email: 'import-admin@college.edu',
    password: 'Password123!',
  });
  adminToken = reg.body.token;
});

describe('Phase 5: Import (OCR + Gemini Schema Validation + Multi-Period Draft)', () => {
  it('returns 503 when GEMINI_API_KEY is missing during upload and validates Gemini schema with retries', async () => {
    const origKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      await expect(generateImportProposal({ pages: [] })).rejects.toMatchObject({
        statusCode: 503,
        code: 'IMPORT_SERVICE_UNAVAILABLE',
      });

      const res = await request(app)
        .post('/api/import/timetable')
        .set('Authorization', `Bearer ${adminToken}`)
        .field('academicContext', JSON.stringify({}))
        .attach('file', Buffer.from('img'), 'tt.png');
      expect(res.statusCode).toBe(503);
      expect(res.body.error.code).toBe('IMPORT_SERVICE_UNAVAILABLE');
    } finally {
      if (origKey !== undefined) process.env.GEMINI_API_KEY = origKey;
    }

    // Now test Zod validation + retry with mocked aiClient
    process.env.GEMINI_API_KEY = 'fake-test-key';
    const mockAi = {
      models: {
        generateContent: jest
          .fn()
          .mockResolvedValueOnce({ text: 'not valid json' })
          .mockResolvedValueOnce({
            text: JSON.stringify({
              status: 'PROPOSAL',
              days: ['Monday'],
              periods: ['09:00'],
              entries: [
                {
                  day: 'Monday',
                  startPeriodReference: { text: '09:00' },
                  subjectReference: { text: 'DBMS' },
                  facultyReference: { text: 'Patil' },
                  roomReference: { text: 'Lab 1' },
                },
              ],
              unresolvedEntities: [],
              warnings: [],
            }),
          }),
      },
    };
    const proposal = await generateImportProposal({ pages: [{ text: 'DBMS' }] }, { aiClient: mockAi, maxRetries: 2 });
    expect(proposal.entries).toHaveLength(1);
    expect(mockAi.models.generateContent).toHaveBeenCalledTimes(2);

    // Verify 404 / 401 / 429 error diagnostics name exact env vars to change
    const err404Ai = { models: { generateContent: jest.fn().mockRejectedValue(Object.assign(new Error('Model not found'), { status: 404 })) } };
    await expect(generateImportProposal({ pages: [] }, { aiClient: err404Ai, maxRetries: 0 })).rejects.toMatchObject({
      code: 'GEMINI_MODEL_NOT_FOUND',
      message: expect.stringMatching(/GEMINI_IMPORT_MODEL/),
    });

    const err401Ai = { models: { generateContent: jest.fn().mockRejectedValue(Object.assign(new Error('API key invalid'), { status: 401 })) } };
    await expect(generateImportProposal({ pages: [] }, { aiClient: err401Ai, maxRetries: 0 })).rejects.toMatchObject({
      code: 'GEMINI_INVALID_KEY',
      message: expect.stringMatching(/GEMINI_API_KEY/),
    });

    const err429Ai = { models: { generateContent: jest.fn().mockRejectedValue(Object.assign(new Error('Quota exceeded'), { status: 429 })) } };
    await expect(generateImportProposal({ pages: [] }, { aiClient: err429Ai, maxRetries: 0, retryBaseMs: 0 })).rejects.toMatchObject({
      code: 'GEMINI_QUOTA_EXCEEDED',
      statusCode: 429,
      message: expect.stringMatching(/GEMINI_API_KEY/),
    });

    // Verify 503 overload retries primary then falls back to GEMINI_IMPORT_FALLBACK_MODEL
    const validProposalPayload = JSON.stringify({
      status: 'PROPOSAL',
      days: ['Monday'],
      periods: ['09:00'],
      entries: [],
      unresolvedEntities: [],
      warnings: [],
    });
    const fbMock = jest
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('503 high demand'), { status: 503 }))
      .mockRejectedValueOnce(Object.assign(new Error('503 high demand'), { status: 503 }))
      .mockResolvedValueOnce({ text: validProposalPayload });
    const prevFb = process.env.GEMINI_IMPORT_FALLBACK_MODEL;
    process.env.GEMINI_IMPORT_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
    try {
      const fbRes = await generateImportProposal(
        { pages: [{ text: 'TT' }] },
        { aiClient: { models: { generateContent: fbMock } }, maxRetries: 1, retryBaseMs: 1 }
      );
      expect(fbRes.status).toBe('PROPOSAL');
      expect(fbMock).toHaveBeenCalledTimes(3);
      expect(fbMock.mock.calls[2][0].model).toBe('gemini-3.5-flash-lite');
    } finally {
      if (prevFb === undefined) delete process.env.GEMINI_IMPORT_FALLBACK_MODEL;
      else process.env.GEMINI_IMPORT_FALLBACK_MODEL = prevFb;
    }

    if (origKey !== undefined) process.env.GEMINI_API_KEY = origKey;
    else delete process.env.GEMINI_API_KEY;
  });

  it('returns 503 for PDF OCR when neither GCS_BUCKET_NAME nor pdftoppm is available', async () => {
    await expect(processPdf(Buffer.from('%PDF-1.4'), undefined, 'test')).rejects.toMatchObject({
      statusCode: 503,
    });
  });

  it('creates multi-period draft using real eligibleFacultyIds and divisionId from schedulerInput', async () => {
    const auth = { Authorization: `Bearer ${adminToken}` };

    await CollegeConfig.create({
      name: 'Test College',
      workingDays: ['Monday', 'Tuesday'],
      collegeStartTime: '09:00',
      collegeEndTime: '12:00',
      periods: [
        { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60, type: 'TEACHING', enabled: true },
        { id: 'P2', name: 'P2', startTime: '10:00', endTime: '11:00', durationMinutes: 60, type: 'TEACHING', enabled: true },
      ],
      breaks: [{ id: 'LUNCH', name: 'Lunch', startTime: '11:00', endTime: '12:00', type: 'LUNCH' }],
    });

    const year = await AcademicYear.create({ name: '2026-27' });
    const sem = await Semester.create({ name: 'Sem 1', academicYearId: year._id });
    const dept = await Department.create({ name: 'CSE', code: 'CSE' });
    const div = await Division.create({ name: 'Div A', departmentId: dept._id, semesterId: sem._id });
    const fac = await Faculty.create({ name: 'Prof. Patil', employeeId: 'F001', departmentId: dept._id });
    await FacultyAvailability.create({
      facultyId: fac._id,
      schedule: [{ day: 'Monday', availablePeriods: ['P1', 'P2'] }],
    });
    const rType = await ResourceType.create({ name: 'Lab' });
    const resRoom = await Resource.create({
      name: 'Lab 1',
      code: 'L1',
      resourceTypeId: rType._id,
      resourceCategory: 'LAB',
      capacity: 30,
    });

    const { subject } = await SessionGenerationService.generateSessionsForSubject({
      name: 'DBMS Lab',
      code: 'CS302L',
      departmentId: dept._id,
      semesterId: sem._id,
      divisionId: div._id,
      type: 'PRACTICAL',
      requiredPeriodsPerWeek: 2,
      periodsPerSession: 2, // 2-period lab!
      minimumCapacity: 30,
      eligibleFacultyIds: [fac._id],
      requiredResourceTypeId: rType._id,
    });

    const importSession = await ImportSession.create({
      status: 'REVIEW_REQUIRED',
      academicContext: {
        academicYearId: year._id,
        semesterId: sem._id,
        departmentId: dept._id,
        divisionIds: [div._id],
      },
      geminiProposal: {
        days: ['Monday'],
        periods: ['09:00'],
        entries: [
          {
            day: 'Monday',
            startPeriodReference: { text: '09:00' },
            subjectReference: { text: 'DBMS Lab' },
            facultyReference: { text: 'Patil' },
            roomReference: { text: 'Lab 1' },
          },
        ],
      },
      entities: [
        { type: 'SUBJECT', rawText: 'DBMS Lab', status: 'RESOLVED', resolvedId: subject._id },
        { type: 'FACULTY', rawText: 'Patil', status: 'RESOLVED', resolvedId: fac._id },
        { type: 'RESOURCE', rawText: 'Lab 1', status: 'RESOLVED', resolvedId: resRoom._id },
        { type: 'DAY', rawText: 'Monday', status: 'RESOLVED', resolvedValue: 'Monday' },
        { type: 'PERIOD', rawText: '09:00', status: 'RESOLVED', resolvedValue: 'P1' },
      ],
    });

    const draftRes = await request(app)
      .post(`/api/import/timetable/${importSession._id}/create-draft`)
      .set(auth);

    expect(draftRes.statusCode).toBe(200);
    expect(draftRes.body.status).toBe('DRAFT');
    expect(draftRes.body.entries).toHaveLength(1);
    expect(draftRes.body.entries[0].divisionId.toString()).toBe(div._id.toString());
    // Must derive [P1, P2] from durationPeriods=2, NOT hardcoded [P1]!
    expect(draftRes.body.entries[0].periodIds).toEqual(['P1', 'P2']);
  });
});
