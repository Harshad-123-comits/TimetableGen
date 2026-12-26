const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../index');
const CollegeConfig = require('../models/CollegeConfig');
const { AcademicYear, Semester } = require('../models/AcademicHierarchy');
const { seedInitialAdmin } = require('../scripts/seedAdmin');
const calendarService = require('../services/calendarService');

let mongoServer;
let adminToken;
let facultyToken;
let year;
let sem;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
}, 30000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
}, 30000);

beforeEach(async () => {
  const collections = await mongoose.connection.db.collections();
  for (const col of collections) {
    await col.deleteMany({});
  }

  await seedInitialAdmin({
    name: 'Calendar Admin',
    email: 'caladmin@test.edu',
    password: 'Password123!',
  });
  const adminLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'caladmin@test.edu', password: 'Password123!' });
  adminToken = adminLogin.body.token;

  const facReg = await request(app)
    .post('/api/auth/register')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      name: 'Calendar Faculty',
      email: 'calfac@test.edu',
      password: 'Password123!',
      role: 'FACULTY',
    });
  facultyToken = facReg.body.token;

  year = await AcademicYear.create({ name: '2026-27' });
  sem = await Semester.create({ name: 'Semester 1', academicYearId: year._id });

  await CollegeConfig.create({
    name: 'Calendar Test College',
    workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    collegeStartTime: '09:00',
    collegeEndTime: '16:00',
    periods: [
      { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60, type: 'TEACHING', enabled: true },
      { id: 'P2', name: 'P2', startTime: '10:00', endTime: '11:00', durationMinutes: 60, type: 'TEACHING', enabled: true },
      { id: 'P3', name: 'P3', startTime: '11:00', endTime: '12:00', durationMinutes: 60, type: 'TEACHING', enabled: true },
      { id: 'LUNCH', name: 'Lunch', startTime: '12:00', endTime: '13:00', durationMinutes: 60, type: 'LUNCH', enabled: true },
      { id: 'P4', name: 'P4', startTime: '13:00', endTime: '14:00', durationMinutes: 60, type: 'TEACHING', enabled: true },
    ],
    breaks: [{ id: 'LUNCH', name: 'Lunch', startTime: '12:00', endTime: '13:00', type: 'LUNCH' }],
    daySchedules: [
      { day: 'Saturday', enabledPeriodIds: ['P1', 'P2'] },
    ],
  });
});

describe('Phase 1: Academic Calendar (calendarService & /api/calendar)', () => {
  it('normalizes IST midnight ISO timestamps without UTC-1 day shift', () => {
    // 2026-08-17T00:00:00+05:30 === 2026-08-16T18:30:00.000Z (Sunday in UTC, Monday in IST)
    const normalized = calendarService.normalizeCalendarDate('2026-08-17T00:00:00+05:30', 'Asia/Kolkata');
    expect(normalized).toBe('2026-08-17');

    const cal = {
      startDate: '2026-08-17T00:00:00+05:30',
      endDate: '2026-08-21T00:00:00+05:30',
      workingWeekdays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      holidays: [{ date: '2026-08-17T00:00:00+05:30', name: 'Parsi New Year' }],
      vacations: [],
      noTeachingRanges: [],
      dayOverrides: [],
    };
    const normCal = calendarService.validateAndNormalizeCalendarInput(cal);
    expect(normCal.startDate).toBe('2026-08-17');
    expect(normCal.endDate).toBe('2026-08-21');

    const counts = calendarService.teachingDaysPerWeekday(normCal);
    expect(counts).toEqual({
      Monday: 0,
      Tuesday: 1,
      Wednesday: 1,
      Thursday: 1,
      Friday: 1,
      Saturday: 0,
    });
  });

  it('handles vacations spanning month ends and excludes noTeachingRanges', () => {
    // Oct 26 (Mon) .. Nov 6 (Fri), 2026 -> 10 weekdays total
    // Vacation Oct 29 (Thu) .. Nov 2 (Mon) -> removes Thu, Fri, (Sat/Sun skipped), Mon = 3 weekdays removed
    // NoTeaching Nov 5 (Thu) .. Nov 6 (Fri) -> removes Thu, Fri = 2 weekdays removed
    // Remaining: Oct 26(M), Oct 27(T), Oct 28(W), Nov 3(T), Nov 4(W) = 5 days
    const normCal = calendarService.validateAndNormalizeCalendarInput({
      startDate: '2026-10-26',
      endDate: '2026-11-06',
      workingWeekdays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      vacations: [{ from: '2026-10-29', to: '2026-11-02', name: 'Mid-Term Break' }],
      noTeachingRanges: [{ from: '2026-11-05', to: '2026-11-06', reason: 'Class Tests' }],
    });

    const dates = calendarService.teachingDates(normCal);
    expect(dates.map((d) => d.date)).toEqual([
      '2026-10-26',
      '2026-10-27',
      '2026-10-28',
      '2026-11-03',
      '2026-11-04',
    ]);
    expect(calendarService.teachingDaysPerWeekday(normCal)).toEqual({
      Monday: 1,
      Tuesday: 2,
      Wednesday: 2,
      Thursday: 0,
      Friday: 0,
      Saturday: 0,
    });
  });

  it('handles leap day (2024-02-29), rejects non-leap 2026-02-29, and iterates DST-free cleanly', () => {
    const leapCal = calendarService.validateAndNormalizeCalendarInput({
      startDate: '2024-02-26',
      endDate: '2024-03-01',
      workingWeekdays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    });
    const dates = calendarService.teachingDates(leapCal);
    expect(dates.map((d) => d.date)).toContain('2024-02-29');
    expect(dates).toHaveLength(5);

    expect(() =>
      calendarService.validateAndNormalizeCalendarInput({
        startDate: '2026-02-29',
        endDate: '2026-03-05',
      })
    ).toThrow(/Invalid calendar date/i);
  });

  it('applies dayOverrides so an overridden Saturday follows another weekday schedule & hours', async () => {
    const config = await CollegeConfig.findOne({ isActive: true }).lean();
    // Week 2026-08-17 (Mon) .. 2026-08-22 (Sat)
    // workingWeekdays = Mon-Fri; Saturday 2026-08-22 overridden to follow Monday (4 teaching hours instead of Sat 2h)
    // Regular Monday 2026-08-17 is holiday -> Monday count stays 1 via Saturday override!
    const cal = calendarService.validateAndNormalizeCalendarInput({
      startDate: '2026-08-17',
      endDate: '2026-08-22',
      workingWeekdays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      holidays: [{ date: '2026-08-17', name: 'Monday Holiday' }],
      dayOverrides: [{ date: '2026-08-22', followsWeekday: 'Monday' }],
    });

    const summary = calendarService.computeCalendarSummary(cal, config);
    expect(summary.totalTeachingDays).toBe(5);
    expect(summary.teachingDaysPerWeekday.Monday).toBe(1);
    expect(summary.effectiveWeeks).toBe(1);
    // 5 days * 4 teaching periods/day * 1 hr = 20 hours (Mon via Sat uses Monday's 4 periods)
    expect(summary.totalAvailableTeachingHours).toBe(20);
  });

  it('throws clear errors on empty/missing calendar, invalid ranges, and overlapping exclusions', () => {
    expect(() => calendarService.computeCalendarSummary(null)).toThrow(/No active semester calendar/i);
    try {
      calendarService.computeCalendarSummary(null);
    } catch (err) {
      expect(err.code).toBe('CALENDAR_MISSING');
    }

    expect(() =>
      calendarService.validateAndNormalizeCalendarInput({
        startDate: '2026-08-17',
        endDate: '2026-08-21',
        workingWeekdays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
        vacations: [{ from: '2026-08-17', to: '2026-08-21', name: 'Full Vacation' }],
      })
    ).toThrow(/zero teaching days|EMPTY_TEACHING_CALENDAR/i);

    expect(() =>
      calendarService.validateAndNormalizeCalendarInput({
        startDate: '2026-08-25',
        endDate: '2026-08-17',
      })
    ).toThrow(/startDate.*endDate/i);

    expect(() =>
      calendarService.validateAndNormalizeCalendarInput({
        startDate: '2026-08-17',
        endDate: '2026-09-10',
        holidays: [{ date: '2026-10-02', name: 'Outside Semester' }],
      })
    ).toThrow(/inside semester/i);

    expect(() =>
      calendarService.validateAndNormalizeCalendarInput({
        startDate: '2026-08-17',
        endDate: '2026-09-30',
        vacations: [
          { from: '2026-08-20', to: '2026-08-25', name: 'V1' },
          { from: '2026-08-24', to: '2026-08-28', name: 'V2' },
        ],
      })
    ).toThrow(/overlap/i);
  });

  it('exposes /api/calendar CRUD (ADMIN write, FACULTY read), deduplicates holidays, updates version & setup status', async () => {
    // Initially setup/status includes semesterCalendar warning
    const statusBefore = await request(app)
      .get('/api/setup/status')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(statusBefore.statusCode).toBe(200);
    const calItemBefore = statusBefore.body.items.find((i) => i.key === 'semesterCalendar');
    expect(calItemBefore).toBeDefined();
    expect(calItemBefore.status).toBe('warnings');

    const createRes = await request(app)
      .post('/api/calendar')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year._id.toString(),
        semesterId: sem._id.toString(),
        name: 'Odd Sem 2026',
        startDate: '2026-08-03',
        endDate: '2026-10-30',
        workingWeekdays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
        holidays: [
          { date: '2026-08-15', name: 'Independence Day' },
          { date: '2026-08-15', name: 'Independence Day Duplicate' },
          { date: '2026-10-02', name: 'Gandhi Jayanti' },
        ],
        vacations: [{ from: '2026-09-07', to: '2026-09-11', name: 'Mid-Sem Break' }],
      });
    expect(createRes.statusCode).toBe(201);
    expect(createRes.body.holidays).toHaveLength(2);
    expect(createRes.body.calendarVersion).toBe(1);
    expect(createRes.body.summary.totalTeachingDays).toBeGreaterThan(50);

    const calId = createRes.body._id;

    // FACULTY can read but cannot write
    const facList = await request(app)
      .get('/api/calendar')
      .set('Authorization', `Bearer ${facultyToken}`);
    expect(facList.statusCode).toBe(200);
    expect(facList.body).toHaveLength(1);

    const facWrite = await request(app)
      .post('/api/calendar')
      .set('Authorization', `Bearer ${facultyToken}`)
      .send({});
    expect(facWrite.statusCode).toBe(403);

    // Invalid ID returns 400 INVALID_ID
    const badGet = await request(app)
      .get('/api/calendar/not-a-valid-id')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(badGet.statusCode).toBe(400);
    expect(badGet.body.error?.code).toBe('INVALID_ID');

    // Update bumps calendarVersion
    const updRes = await request(app)
      .put(`/api/calendar/${calId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Odd Sem 2026 Updated' });
    expect(updRes.statusCode).toBe(200);
    expect(updRes.body.calendarVersion).toBe(2);

    // Setup status now shows semesterCalendar complete
    const statusAfter = await request(app)
      .get('/api/setup/status')
      .set('Authorization', `Bearer ${adminToken}`);
    const calItemAfter = statusAfter.body.items.find((i) => i.key === 'semesterCalendar');
    expect(calItemAfter.status).toBe('complete');

    // Delete
    const delRes = await request(app)
      .delete(`/api/calendar/${calId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.statusCode).toBe(200);
  });
});
