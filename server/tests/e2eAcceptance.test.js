const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../index');
const { seedDemoData } = require('../scripts/seedDemo');

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe('Phase 8 Scripted End-to-End Acceptance Test', () => {
  it('runs health -> seed -> login -> generate (2 divisions) -> validate & move -> request-approval -> approve -> publish -> export PDF & CSV', async () => {
    // 1. Health check
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.body.status).toBe('ok');

    // 2. Seed demo college and login as ADMIN
    const seeded = await seedDemoData();
    const loginRes = await request(app).post('/api/auth/login').send({
      email: seeded.adminUser.email,
      password: process.env.SEED_ADMIN_PASSWORD || 'Admin@12345',
    });
    expect(loginRes.statusCode).toBe(200);
    expect(loginRes.body.token).toBeTruthy();
    const auth = { Authorization: `Bearer ${loginRes.body.token}` };

    // 3. Generate a timetable covering both seeded divisions via async job
    const jobStart = await request(app)
      .post('/api/scheduler/jobs')
      .set(auth)
      .send({
        semesterId: seeded.semester._id,
        divisionIds: seeded.divisions.map((d) => d._id),
      });
    expect(jobStart.statusCode).toBe(202);

    let jobPoll;
    const deadline = Date.now() + 40000;
    while (Date.now() < deadline) {
      jobPoll = await request(app)
        .get(`/api/scheduler/jobs/${jobStart.body.jobId}`)
        .set(auth);
      expect(jobPoll.statusCode).toBe(200);
      if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(jobPoll.body.status)) {
        break;
      }
      await new Promise((r) => setTimeout(r, 200));
    }

    expect(jobPoll.body.status).toBe('COMPLETED');
    const generated = jobPoll.body.result;
    expect(['OPTIMAL', 'FEASIBLE']).toContain(generated.status);
    expect(generated.timetableId).toBeDefined();
    expect(generated.timetable.length).toBeGreaterThan(0);

    const ttId = generated.timetableId;
    const initialRes = await request(app).get(`/api/scheduler/timetables/${ttId}`).set(auth);
    expect(initialRes.statusCode).toBe(200);
    let currentTt = initialRes.body;
    expect(['OPTIMAL', 'FEASIBLE', 'DRAFT']).toContain(currentTt.status);

    // 4. Find an occupiable free target slot for a single-period lecture and validate + move
    const teachingPeriods = (currentTt.configurationSnapshot?.periods || [])
      .filter((p) => !p.type || p.type === 'TEACHING')
      .map((p) => String(p.id || p._id));
    const days = currentTt.configurationSnapshot?.days || ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

    const singleEntry = currentTt.entries.find((e) => (e.periodIds || []).length === 1);
    expect(singleEntry).toBeDefined();

    let movedTt = null;
    for (const day of days) {
      for (const periodId of teachingPeriods) {
        if (day === singleEntry.day && String(periodId) === String(singleEntry.startPeriodId)) {
          continue;
        }
        const validateRes = await request(app)
          .post('/api/scheduler/validate-move')
          .set(auth)
          .send({
            timetableId: ttId,
            sessionId: singleEntry.sessionId,
            targetDay: day,
            targetStartPeriodId: periodId,
          });
        expect(validateRes.statusCode).toBe(200);
        if (validateRes.body.isValid) {
          const moveRes = await request(app)
            .put(`/api/scheduler/timetables/${ttId}/move`)
            .set(auth)
            .send({
              sessionId: singleEntry.sessionId,
              targetDay: day,
              targetStartPeriodId: periodId,
              expectedVersion: currentTt.version,
            });
          if (moveRes.statusCode === 200) {
            movedTt = moveRes.body;
            break;
          }
        }
      }
      if (movedTt) break;
    }

    expect(movedTt).not.toBeNull();
    expect(movedTt.version).toBe(currentTt.version + 1);
    currentTt = movedTt;

    // 5. Request Approval -> Approve -> Publish
    const reqApprovalRes = await request(app)
      .post(`/api/scheduler/timetables/${ttId}/request-approval`)
      .set(auth)
      .send({ expectedVersion: currentTt.version });
    expect(reqApprovalRes.statusCode).toBe(200);
    expect(reqApprovalRes.body.status).toBe('APPROVAL_REQUESTED');

    const approveRes = await request(app)
      .post(`/api/scheduler/timetables/${ttId}/approve`)
      .set(auth)
      .send({ expectedVersion: reqApprovalRes.body.version });
    expect(approveRes.statusCode).toBe(200);
    expect(approveRes.body.status).toBe('APPROVED');

    const publishRes = await request(app)
      .post(`/api/scheduler/timetables/${ttId}/publish`)
      .set(auth)
      .send({ expectedVersion: approveRes.body.version });
    expect(publishRes.statusCode).toBe(200);
    expect(publishRes.body.status).toBe('PUBLISHED');

    // 6. Export CSV and PDF
    const csvRes = await request(app).get(`/api/export/timetable/${ttId}/csv`).set(auth);
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('Subject');

    const pdfRes = await request(app)
      .get(`/api/export/timetable/${ttId}/pdf`)
      .set(auth)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.body.slice(0, 5).toString('utf8')).toBe('%PDF-');

    // 7. Verify full audit trail
    const auditRes = await request(app).get(`/api/scheduler/timetables/${ttId}/audit`).set(auth);
    expect(auditRes.statusCode).toBe(200);
    const actions = auditRes.body.map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['GENERATED', 'MOVE_SESSION', 'REQUEST_APPROVAL', 'APPROVED', 'PUBLISHED']));
  }, 60000);
});
