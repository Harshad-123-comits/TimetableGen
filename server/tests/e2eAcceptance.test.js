const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../index');
const { seedDemoData } = require('../scripts/seedDemo');
const { Subject } = require('../models/Subject');
const Notification = require('../models/Notification');
const Timetable = require('../models/Timetable');

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

const loginAs = async (email, password) => {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.statusCode).toBe(200);
  expect(res.body.token).toBeTruthy();
  return { Authorization: `Bearer ${res.body.token}` };
};

const waitForJob = async (jobId, auth, timeoutMs = 40000) => {
  const deadline = Date.now() + timeoutMs;
  let pollRes;
  while (Date.now() < deadline) {
    pollRes = await request(app).get(`/api/scheduler/jobs/${jobId}`).set(auth);
    expect(pollRes.statusCode).toBe(200);
    if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(pollRes.body.status)) {
      return pollRes.body;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for job ${jobId}`);
};

describe('Phase I End-to-End Acceptance Journeys', () => {
  it('Journey A & D: Weekly flow (setup status, precheck block/fix, generate, lock, resolve-unlocked, edit, final validate, publish, notify, exports, role checks)', async () => {
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.statusCode).toBe(200);

    const seeded = await seedDemoData();
    const adminAuth = await loginAs(seeded.adminUser.email, process.env.SEED_ADMIN_PASSWORD || 'Admin@12345');
    const facultyAuth = await loginAs(seeded.facultyUser.email, 'Faculty@12345');

    // Role checks (Journey D)
    const facWriteBlock = await request(app).post('/api/scheduler/jobs').set(facultyAuth).send({ semesterId: seeded.semester._id });
    expect(facWriteBlock.statusCode).toBe(403);
    const facSetupBlock = await request(app).get('/api/setup/status').set(facultyAuth);
    expect(facSetupBlock.statusCode).toBe(403);

    // Master Data setup status complete
    const setupRes = await request(app).get('/api/setup/status').set(adminAuth);
    expect(setupRes.statusCode).toBe(200);
    expect(setupRes.body.overallProgress).toBeGreaterThanOrEqual(80);
    expect(setupRes.body.isReady).toBe(true);

    // Precheck: introduce NO_ELIGIBLE_FACULTY error -> blocks -> fix -> passes
    const badSubRes = await request(app)
      .post('/api/subject')
      .set(adminAuth)
      .send({
        name: 'Temp Broken Subject',
        code: 'TMP99',
        departmentId: String(seeded.department._id),
        semesterId: String(seeded.semester._id),
        divisionId: String(seeded.divisions[0]._id),
        type: 'THEORY',
        requiredPeriodsPerWeek: 1,
        periodsPerSession: 1,
        eligibleFacultyIds: [String(seeded.faculty[0]._id)],
      });
    expect(badSubRes.statusCode).toBe(201);
    const { TeachingSession } = require('../models/Subject');
    await Subject.findByIdAndUpdate(badSubRes.body.subject._id, { eligibleFacultyIds: [] });
    await TeachingSession.updateMany({ subjectId: badSubRes.body.subject._id }, { eligibleFacultyIds: [] });

    const blockedPre = await request(app)
      .post('/api/scheduler/precheck')
      .set(adminAuth)
      .send({
        academicYearId: seeded.year._id,
        semesterId: seeded.semester._id,
        departmentId: seeded.department._id,
        divisionIds: seeded.divisions.map((d) => d._id),
      });
    expect(blockedPre.statusCode).toBe(200);
    expect(blockedPre.body.canGenerate).toBe(false);
    expect(blockedPre.body.errors.some((e) => e.code === 'NO_ELIGIBLE_FACULTY')).toBe(true);

    // Fix by removing temp broken subject
    await request(app).delete(`/api/subject/${badSubRes.body.subject._id}`).set(adminAuth);
    const passPre = await request(app)
      .post('/api/scheduler/precheck')
      .set(adminAuth)
      .send({
        academicYearId: seeded.year._id,
        semesterId: seeded.semester._id,
        departmentId: seeded.department._id,
        divisionIds: seeded.divisions.map((d) => d._id),
      });
    expect(passPre.statusCode).toBe(200);
    expect(passPre.body.canGenerate).toBe(true);

    // Generate weekly timetable via async job
    const jobStart = await request(app)
      .post('/api/scheduler/jobs')
      .set(adminAuth)
      .send({
        semesterId: seeded.semester._id,
        departmentId: seeded.department._id,
        divisionIds: seeded.divisions.map((d) => d._id),
      });
    expect(jobStart.statusCode).toBe(202);
    const completed = await waitForJob(jobStart.body.jobId, adminAuth);
    expect(completed.status).toBe('COMPLETED');
    const ttId = completed.result.timetableId;

    let currentTt = (await request(app).get(`/api/scheduler/timetables/${ttId}`).set(adminAuth)).body;
    expect(currentTt.entries.length).toBeGreaterThan(0);

    // Lock first session -> Re-solve unlocked
    const firstEntry = currentTt.entries[0];
    const lockRes = await request(app)
      .patch(`/api/scheduler/timetables/${ttId}/lock`)
      .set(adminAuth)
      .send({ sessionId: firstEntry.sessionId, locked: true, expectedVersion: currentTt.version });
    expect(lockRes.statusCode).toBe(200);

    const resolveRes = await request(app)
      .post(`/api/scheduler/timetables/${ttId}/resolve-unlocked`)
      .set(adminAuth)
      .send({ expectedVersion: lockRes.body.version });
    expect(resolveRes.statusCode).toBe(200);

    currentTt = resolveRes.body.timetable || resolveRes.body;
    const lockedStillSame = currentTt.entries.find((e) => String(e.sessionId) === String(firstEntry.sessionId));
    expect(lockedStillSame.day).toBe(firstEntry.day);
    expect(lockedStillSame.startPeriodId).toBe(firstEntry.startPeriodId);

    // Admin finds valid move & applies, then Final Validate -> Publish
    const teachingPeriods = (currentTt.configurationSnapshot?.periods || [])
      .filter((p) => !p.type || p.type === 'TEACHING')
      .map((p) => String(p.id || p._id));
    const days = currentTt.configurationSnapshot?.days || ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    const movable = currentTt.entries.find((e) => !e.locked && (e.periodIds || []).length === 1);
    for (const day of days) {
      let moved = false;
      for (const periodId of teachingPeriods) {
        if (day === movable.day && periodId === movable.startPeriodId) continue;
        const val = await request(app)
          .post('/api/scheduler/validate-move')
          .set(adminAuth)
          .send({ timetableId: ttId, sessionId: movable.sessionId, targetDay: day, targetStartPeriodId: periodId });
        if (val.body.isValid) {
          const mv = await request(app)
            .put(`/api/scheduler/timetables/${ttId}/move`)
            .set(adminAuth)
            .send({ sessionId: movable.sessionId, targetDay: day, targetStartPeriodId: periodId, expectedVersion: currentTt.version });
          if (mv.statusCode === 200) {
            currentTt = mv.body;
            moved = true;
            break;
          }
        }
      }
      if (moved) break;
    }

    const finalVal = await request(app)
      .post(`/api/scheduler/timetables/${ttId}/validate`)
      .set(adminAuth)
      .send({ expectedVersion: currentTt.version });
    expect(finalVal.statusCode).toBe(200);
    expect(finalVal.body.isValid).toBe(true);

    const publishRes = await request(app)
      .post(`/api/scheduler/timetables/${ttId}/publish`)
      .set(adminAuth)
      .send({ expectedVersion: finalVal.body.timetable.version });
    expect(publishRes.statusCode).toBe(200);
    expect(publishRes.body.status).toBe('PUBLISHED');

    // Notifications & Exports
    const pubNotifs = await Notification.find({ type: 'TIMETABLE_PUBLISHED' });
    expect(pubNotifs.length).toBeGreaterThanOrEqual(1);

    const csvRes = await request(app).get(`/api/export/timetable/${ttId}/csv`).set(adminAuth);
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.text).toContain('Subject');

    const pdfRes = await request(app)
      .get(`/api/export/timetable/${ttId}/pdf`)
      .set(adminAuth)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.body.slice(0, 5).toString('utf8')).toBe('%PDF-');
  }, 60000);

  it('Journey B: Update existing (draft v+1 -> edit -> validate -> publish -> rollback -> impact report -> admin apply -> new version)', async () => {
    const seeded = await seedDemoData();
    const adminAuth = await loginAs(seeded.adminUser.email, process.env.SEED_ADMIN_PASSWORD || 'Admin@12345');
    const SessionGenerationService = require('../services/sessionService');
    const { Division } = require('../models/AcademicHierarchy');

    const pubV1 = seeded.publishedTimetable;
    const draftRes = await request(app)
      .post(`/api/scheduler/timetables/${pubV1._id}/create-draft`)
      .set(adminAuth)
      .send({});
    expect(draftRes.statusCode).toBe(200);
    const draftV2 = draftRes.body;
    expect(draftV2.version).toBe(2);

    // Move draft v2 to Tuesday P2 and validate cleanly
    const mv = await request(app)
      .put(`/api/scheduler/timetables/${draftV2._id}/move`)
      .set(adminAuth)
      .send({
        sessionId: draftV2.entries[0].sessionId,
        targetDay: 'Tuesday',
        targetStartPeriodId: 'P2',
        expectedVersion: draftV2.version,
      });
    expect(mv.statusCode).toBe(200);

    const val = await request(app)
      .post(`/api/scheduler/timetables/${draftV2._id}/validate`)
      .set(adminAuth)
      .send({});
    expect(val.statusCode).toBe(200);
    expect(val.body.isValid).toBe(true);

    // Publish v2 directly, then Rollback to v1 -> creates v3 from archived v1
    const pubV2 = await request(app)
      .post(`/api/scheduler/timetables/${draftV2._id}/publish`)
      .set(adminAuth)
      .send({ expectedVersion: val.body.timetable.version });
    expect(pubV2.statusCode).toBe(200);

    const rbRes = await request(app)
      .post(`/api/scheduler/timetables/${pubV2.body._id}/rollback`)
      .set(adminAuth)
      .send({ targetTimetableId: pubV1._id });
    expect(rbRes.statusCode).toBe(200);
    expect(rbRes.body.status).toBe('PUBLISHED');
    expect(rbRes.body.version).toBe(pubV2.body.version + 1);

    // Trigger Impact Report: dedicated ECE published timetable + CSE draft sharing faculty[5] on Tuesday P1
    const eceDiv2 = await Division.create({
      name: 'ECE Div B',
      year: '2nd Year',
      departmentId: seeded.eceDepartment._id,
      semesterId: seeded.semester._id,
    });
    const eceSub2 = await SessionGenerationService.generateSessionsForSubject({
      name: 'Analog Circuits',
      code: 'EC302',
      departmentId: seeded.eceDepartment._id,
      semesterId: seeded.semester._id,
      divisionId: eceDiv2._id,
      year: '2nd Year',
      type: 'THEORY',
      requiredPeriodsPerWeek: 1,
      periodsPerSession: 1,
      eligibleFacultyIds: [seeded.faculty[5]._id],
    });
    const ecePub = await Timetable.create({
      status: 'PUBLISHED',
      version: 1,
      academicContext: { semesterId: seeded.semester._id, departmentId: seeded.eceDepartment._id, divisionIds: [eceDiv2._id] },
      entries: [
        {
          sessionId: eceSub2.sessions[0]._id,
          subjectId: eceSub2.subject._id,
          facultyId: seeded.faculty[5]._id,
          resourceId: seeded.resources[3]._id,
          divisionId: eceDiv2._id,
          day: 'Tuesday',
          startPeriodId: 'P1',
          periodIds: ['P1'],
        },
      ],
    });

    const cseNewSub = await SessionGenerationService.generateSessionsForSubject({
      name: 'Cloud Computing',
      code: 'CS509',
      departmentId: seeded.department._id,
      semesterId: seeded.semester._id,
      divisionId: seeded.divisions[0]._id,
      year: '3rd Year',
      type: 'THEORY',
      requiredPeriodsPerWeek: 1,
      periodsPerSession: 1,
      eligibleFacultyIds: [seeded.faculty[5]._id],
    });
    const cseDraftConflict = await Timetable.create({
      status: 'DRAFT',
      version: 1,
      academicContext: { semesterId: seeded.semester._id, departmentId: seeded.department._id, divisionIds: [seeded.divisions[0]._id] },
      entries: [
        {
          sessionId: cseNewSub.sessions[0]._id,
          subjectId: cseNewSub.subject._id,
          facultyId: seeded.faculty[5]._id,
          resourceId: seeded.resources[0]._id,
          divisionId: seeded.divisions[0]._id,
          day: 'Tuesday',
          startPeriodId: 'P1',
          periodIds: ['P1'],
        },
      ],
    });

    const impRes = await request(app)
      .post('/api/scheduler/impact')
      .set(adminAuth)
      .send({ timetableId: cseDraftConflict._id });
    expect(impRes.statusCode).toBe(200);
    expect(impRes.body.hasImpact).toBe(true);
    expect(impRes.body.status).toBe('READY_TO_APPLY');
    expect(impRes.body.affectedTimetables[0].timetableId.toString()).toBe(ecePub._id.toString());

    const applyImp = await request(app)
      .post(`/api/scheduler/impact/${impRes.body._id}/apply`)
      .set(adminAuth)
      .send({});
    expect(applyImp.statusCode).toBe(200);
    expect(applyImp.body.createdDrafts).toHaveLength(1);
    expect(applyImp.body.createdDrafts[0].version).toBe(2);
  }, 60000);
});
