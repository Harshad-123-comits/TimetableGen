const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const app = require('../index');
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
    name: 'Contract Admin',
    email: 'contract-admin@college.edu',
    password: 'Password123!',
  });
  const regRes = await request(app).post('/api/auth/login').send({
    email: 'contract-admin@college.edu',
    password: 'Password123!',
  });
  adminToken = regRes.body.token;
});

describe('Phase 2: Full Client <-> Server API Contract Integration Suite', () => {
  it('verifies every client endpoint contract end-to-end without 404s or schema mismatches', async () => {
    const authHeader = { Authorization: `Bearer ${adminToken}` };

    // 1. Auth
    const me = await request(app).get('/api/auth/me').set(authHeader);
    expect(me.statusCode).toBe(200);
    expect(me.body.role).toBe('ADMIN');

    const users = await request(app).get('/api/auth/users').set(authHeader);
    expect(users.statusCode).toBe(200);
    expect(users.body).toHaveLength(1);

    // 2. Config initialize + get + update
    const configPayload = {
      name: 'Demo Engineering College',
      workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      collegeStartTime: '09:00',
      collegeEndTime: '17:00',
      periods: [
        { name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60, type: 'TEACHING' },
        { name: 'P2', startTime: '10:00', endTime: '11:00', durationMinutes: 60, type: 'TEACHING' },
      ],
      breaks: [{ name: 'Lunch', startTime: '13:00', endTime: '14:00', type: 'LUNCH' }],
    };
    const initCfg = await request(app).post('/api/config/initialize').set(authHeader).send(configPayload);
    expect(initCfg.statusCode).toBe(200);
    expect(initCfg.body.name).toBe('Demo Engineering College');

    const getCfg = await request(app).get('/api/config').set(authHeader);
    expect(getCfg.statusCode).toBe(200);
    expect(getCfg.body.periods).toHaveLength(2);

    const putCfg = await request(app).put('/api/config').set(authHeader).send(configPayload);
    expect(putCfg.statusCode).toBe(200);

    // 3. Academic Hierarchy CRUD + query params + referential integrity
    const year1 = await request(app).post('/api/academic/years').set(authHeader).send({ name: '2026-27' });
    const year2 = await request(app).post('/api/academic/years').set(authHeader).send({ name: '2027-28' });
    expect(year1.statusCode).toBe(201);
    const updYear = await request(app).put(`/api/academic/years/${year1.body._id}`).set(authHeader).send({ name: '2026-2027' });
    expect(updYear.statusCode).toBe(200);
    expect(updYear.body.name).toBe('2026-2027');

    const sem1 = await request(app)
      .post('/api/academic/semesters')
      .set(authHeader)
      .send({ name: 'Sem 1', academicYearId: year1.body._id });
    await request(app)
      .post('/api/academic/semesters')
      .set(authHeader)
      .send({ name: 'Sem 2', academicYearId: year2.body._id });

    // Query param ?academicYear=
    const semsFiltered = await request(app)
      .get(`/api/academic/semesters?academicYear=${year1.body._id}`)
      .set(authHeader);
    expect(semsFiltered.statusCode).toBe(200);
    expect(semsFiltered.body).toHaveLength(1);
    expect(semsFiltered.body[0]._id).toBe(sem1.body._id);

    // Referential integrity: cannot delete year1 while sem1 exists
    const delYearConflict = await request(app).delete(`/api/academic/years/${year1.body._id}`).set(authHeader);
    expect(delYearConflict.statusCode).toBe(409);

    const dept = await request(app).post('/api/academic/departments').set(authHeader).send({ name: 'CSE', code: 'CSE' });
    expect(dept.statusCode).toBe(201);
    await request(app).put(`/api/academic/departments/${dept.body._id}`).set(authHeader).send({ name: 'Computer Science' });

    const div = await request(app)
      .post('/api/academic/divisions')
      .set(authHeader)
      .send({ name: 'Div A', departmentId: dept.body._id, semesterId: sem1.body._id });
    expect(div.statusCode).toBe(201);

    const divsFiltered = await request(app)
      .get(`/api/academic/divisions?department=${dept.body._id}&semester=${sem1.body._id}`)
      .set(authHeader);
    expect(divsFiltered.statusCode).toBe(200);
    expect(divsFiltered.body).toHaveLength(1);

    const batch = await request(app)
      .post('/api/academic/batches')
      .set(authHeader)
      .send({ name: 'Batch A1', divisionId: div.body._id });
    expect(batch.statusCode).toBe(201);

    const batchesFiltered = await request(app)
      .get(`/api/academic/batches?division=${div.body._id}`)
      .set(authHeader);
    expect(batchesFiltered.statusCode).toBe(200);
    expect(batchesFiltered.body).toHaveLength(1);

    // 4. Faculty CRUD + PUT availability + leave + DELETE
    const fac = await request(app)
      .post('/api/faculty')
      .set(authHeader)
      .send({ name: 'Prof. Ada', employeeId: 'E100', departmentId: dept.body._id });
    expect(fac.statusCode).toBe(201);

    const availPut = await request(app)
      .put(`/api/faculty/${fac.body._id}/availability`)
      .set(authHeader)
      .send({ schedule: [{ day: 'Monday', availablePeriods: ['P1', 'P2'] }] });
    expect(availPut.statusCode).toBe(200);
    expect(availPut.body.schedule).toHaveLength(1);

    const availGet = await request(app).get(`/api/faculty/${fac.body._id}/availability`).set(authHeader);
    expect(availGet.statusCode).toBe(200);

    const leavePost = await request(app)
      .post(`/api/faculty/${fac.body._id}/leave`)
      .set(authHeader)
      .send({ date: '2026-12-20', type: 'FULL_DAY', reason: 'Conference' });
    expect(leavePost.statusCode).toBe(201);

    // 5. Equipment, ResourceTypes, Resources, ResourceValidation
    const eq = await request(app).post('/api/equipment').set(authHeader).send({ name: 'Projector', code: 'PROJ' });
    expect(eq.statusCode).toBe(201);

    const rType = await request(app).post('/api/resources/types').set(authHeader).send({ name: 'Lecture Hall' });
    expect(rType.statusCode).toBe(201);

    const resItem = await request(app)
      .post('/api/resources')
      .set(authHeader)
      .send({
        name: 'Room 101',
        code: 'R101',
        resourceTypeId: rType.body._id,
        resourceCategory: 'ROOM',
        capacity: 70,
        departmentId: dept.body._id,
        equipmentIds: [eq.body._id],
      });
    expect(resItem.statusCode).toBe(201);

    // 6. Subject CRUD + query params + DELETE
    const sub = await request(app)
      .post('/api/subject')
      .set(authHeader)
      .send({
        name: 'Algorithms',
        code: 'CS301',
        departmentId: dept.body._id,
        semesterId: sem1.body._id,
        divisionId: div.body._id,
        type: 'THEORY',
        requiredPeriodsPerWeek: 2,
        periodsPerSession: 1,
        eligibleFacultyIds: [fac.body._id],
      });
    expect(sub.statusCode).toBe(201);

    const subsFiltered = await request(app)
      .get(`/api/subject?department=${dept.body._id}&semester=${sem1.body._id}&division=${div.body._id}`)
      .set(authHeader);
    expect(subsFiltered.statusCode).toBe(200);
    expect(subsFiltered.body).toHaveLength(1);

    const sessions = await request(app).get(`/api/subject/sessions?divisionId=${div.body._id}`).set(authHeader);
    expect(sessions.statusCode).toBe(200);
    expect(sessions.body.length).toBeGreaterThan(0);

    const feas = await request(app)
      .post('/api/resource-validation/check-feasibility')
      .set(authHeader)
      .send({ sessionId: sessions.body[0]._id });
    expect(feas.statusCode).toBe(200);

    // 7. Constraints CRUD + status ARCHIVED + registry
    const reg = await request(app).get('/api/constraints/registry').set(authHeader);
    expect(reg.statusCode).toBe(200);

    const con = await request(app)
      .post('/api/constraints')
      .set(authHeader)
      .send({
        code: 'MAX_CONSECUTIVE_LECTURES',
        name: 'Max 2 Consecutive',
        type: 'HARD',
        scope: 'FACULTY',
        target: { facultyId: fac.body._id },
        parameters: { maximum: 2 },
      });
    expect(con.statusCode).toBe(201);

    const conPatch = await request(app)
      .patch(`/api/constraints/${con.body._id}/status`)
      .set(authHeader)
      .send({ status: 'ARCHIVED' });
    expect(conPatch.statusCode).toBe(200);
    expect(conPatch.body.status).toBe('ARCHIVED');

    // 8. Dashboard summary & timetables list
    const dash = await request(app).get('/api/dashboard/summary').set(authHeader);
    expect(dash.statusCode).toBe(200);
    expect(dash.body.counts.departments).toBe(1);
    expect(dash.body.counts.faculty).toBe(1);
    expect(dash.body.counts.subjects).toBe(1);
    expect(dash.body.counts.resources).toBe(1);

    const tts = await request(app).get('/api/scheduler/timetables').set(authHeader);
    expect(tts.statusCode).toBe(200);

    // 9. Delete endpoints (subject, faculty, batch, division, semester, department, year)
    expect((await request(app).delete(`/api/subject/${sub.body.subject._id}`).set(authHeader)).statusCode).toBe(200);
    expect((await request(app).delete(`/api/faculty/${fac.body._id}`).set(authHeader)).statusCode).toBe(200);
    expect((await request(app).delete(`/api/academic/batches/${batch.body._id}`).set(authHeader)).statusCode).toBe(200);
    expect((await request(app).delete(`/api/academic/divisions/${div.body._id}`).set(authHeader)).statusCode).toBe(200);
    expect((await request(app).delete(`/api/academic/semesters/${sem1.body._id}`).set(authHeader)).statusCode).toBe(200);
    expect((await request(app).delete(`/api/academic/departments/${dept.body._id}`).set(authHeader)).statusCode).toBe(200);
    expect((await request(app).delete(`/api/academic/years/${year1.body._id}`).set(authHeader)).statusCode).toBe(200);
  });
});
