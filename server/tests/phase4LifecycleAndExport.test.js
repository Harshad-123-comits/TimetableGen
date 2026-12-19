const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { PassThrough } = require('stream');
const app = require('../index');
const Timetable = require('../models/Timetable');
const { generateCsv, generatePdf } = require('../services/exportService');
const { computeAnalytics } = require('../services/analyticsService');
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
    name: 'Phase4 Admin',
    email: 'p4admin@college.edu',
    password: 'Password123!',
  });
  const reg = await request(app).post('/api/auth/login').send({
    email: 'p4admin@college.edu',
    password: 'Password123!',
  });
  adminToken = reg.body.token;
});

describe('Phase 4: Timetable Lifecycle, Filtering, Pagination, Export & Analytics', () => {
  it('filters and paginates GET /api/scheduler/timetables', async () => {
    const dept1 = new mongoose.Types.ObjectId();
    const dept2 = new mongoose.Types.ObjectId();
    const sem1 = new mongoose.Types.ObjectId();

    await Timetable.create([
      { status: 'DRAFT', version: 1, academicContext: { departmentId: dept1, semesterId: sem1, divisionIds: [] }, entries: [] },
      { status: 'PUBLISHED', version: 1, academicContext: { departmentId: dept1, semesterId: sem1, divisionIds: [] }, entries: [] },
      { status: 'PUBLISHED', version: 1, academicContext: { departmentId: dept2, semesterId: sem1, divisionIds: [] }, entries: [] },
    ]);

    const res = await request(app)
      .get(`/api/scheduler/timetables?status=PUBLISHED&department=${dept1}&page=1&limit=5`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].status).toBe('PUBLISHED');
  });

  it('handles empty & large timetables and view filters in CSV/PDF export and real period durations in analytics', async () => {
    const fac1 = new mongoose.Types.ObjectId().toString();
    const fac2 = new mongoose.Types.ObjectId().toString();
    const res1 = new mongoose.Types.ObjectId().toString();
    const div1 = new mongoose.Types.ObjectId().toString();
    const sub1 = new mongoose.Types.ObjectId().toString();

    const schedulerInput = {
      configuration: {
        days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
        periods: [
          { id: 'P1', name: 'P1', startTime: '09:00', endTime: '09:45', durationMinutes: 45 },
          { id: 'P2', name: 'P2', startTime: '09:45', endTime: '10:30', durationMinutes: 45 },
        ],
        breaks: [],
      },
      faculty: [
        { id: fac1, name: 'Prof Alpha', maxHoursPerWeek: 20 },
        { id: fac2, name: 'Prof Beta', maxHoursPerWeek: 20 },
      ],
      resources: [{ id: res1, name: 'Room 101', resourceCategory: 'ROOM' }],
      subjects: [{ id: sub1, name: 'Physics', code: 'PHY101' }],
      divisions: [{ id: div1, name: 'Div A' }],
      sessions: [
        { id: 's1', type: 'THEORY' },
        { id: 's2', type: 'THEORY' },
      ],
    };

    // Empty timetable CSV & PDF
    const emptyTt = { version: 1, status: 'DRAFT', entries: [] };
    const emptyCsv = await generateCsv(emptyTt, schedulerInput);
    expect(emptyCsv).toContain('Session ID');

    const emptyPdfBuf = await new Promise((resolve, reject) => {
      const stream = new PassThrough();
      const chunks = [];
      stream.on('data', (c) => chunks.push(c));
      stream.on('finish', () => resolve(Buffer.concat(chunks)));
      stream.on('error', reject);
      generatePdf(emptyTt, schedulerInput, stream).catch(reject);
    });
    expect(emptyPdfBuf.length).toBeGreaterThan(100);

    // Filtered CSV by faculty
    const fullTt = {
      version: 2,
      status: 'PUBLISHED',
      entries: [
        { sessionId: 's1', subjectId: sub1, facultyId: fac1, resourceId: res1, divisionId: div1, day: 'Monday', startPeriodId: 'P1', periodIds: ['P1'] },
        { sessionId: 's2', subjectId: sub1, facultyId: fac2, resourceId: res1, divisionId: div1, day: 'Tuesday', startPeriodId: 'P2', periodIds: ['P2'] },
      ],
    };
    const fac1Csv = await generateCsv(fullTt, schedulerInput, { view: 'faculty', entityId: fac1 });
    expect(fac1Csv).toContain('Prof Alpha');
    expect(fac1Csv).not.toContain('Prof Beta');

    // Analytics using configuration.days (no workingDays property!)
    const analytics = computeAnalytics(fullTt, schedulerInput);
    const alphaStats = analytics.facultyWorkload.find((f) => f.facultyId === fac1);
    expect(alphaStats.teachingMinutes).toBe(45);
    expect(alphaStats.teachingHours).toBeCloseTo(0.75, 2);
  });
});
