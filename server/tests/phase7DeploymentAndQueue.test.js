const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../index');
const solverQueue = require('../services/solverQueue');
const { getPythonExecutable } = require('../config/python');
const { seedDemoData } = require('../scripts/seedDemo');

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
}, 30000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
}, 30000);

describe('Phase 7: Deployment Config, Health Checks, Solver Queue & Async Jobs', () => {
  it('honours process.env.PYTHON_EXECUTABLE in getPythonExecutable()', () => {
    const prev = process.env.PYTHON_EXECUTABLE;
    try {
      process.env.PYTHON_EXECUTABLE = '/custom/venv/bin/python';
      expect(getPythonExecutable()).toBe('/custom/venv/bin/python');
    } finally {
      if (prev === undefined) delete process.env.PYTHON_EXECUTABLE;
      else process.env.PYTHON_EXECUTABLE = prev;
    }
  });

  it('GET /api/health reports connected MongoDB, available Python solver, and queue stats', async () => {
    const res = await request(app).get('/api/health');
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe('connected');
    expect(res.body.solver).toBe('available');
    expect(res.body.queue).toEqual(
      expect.objectContaining({
        activeSolves: expect.any(Number),
        queuedSolves: expect.any(Number),
        maxConcurrent: expect.any(Number),
      })
    );
    expect(res.body.ai).toEqual(
      expect.objectContaining({
        configured: expect.any(Boolean),
        constraintModel: expect.any(String),
        importModel: expect.any(String),
      })
    );
    expect(Object.prototype.hasOwnProperty.call(res.body.ai, 'lastSuccessfulCheck')).toBe(true);
    expect(JSON.stringify(res.body.ai)).not.toMatch(/AIza/);
  });

  it('GET /api/health returns 503 when PYTHON_EXECUTABLE is invalid', async () => {
    const prev = process.env.PYTHON_EXECUTABLE;
    try {
      process.env.PYTHON_EXECUTABLE = '/nonexistent/path/to/python';
      const res = await request(app).get('/api/health');
      expect(res.statusCode).toBe(503);
      expect(res.body.status).toBe('error');
      expect(res.body.solver).toBe('unavailable');
    } finally {
      if (prev === undefined) delete process.env.PYTHON_EXECUTABLE;
      else process.env.PYTHON_EXECUTABLE = prev;
    }
  });

  it('caps concurrent solves in solverQueue and kills active children on shutdown', async () => {
    let maxObservedActive = 0;
    let currentActive = 0;

    const tasks = Array.from({ length: 4 }, () =>
      solverQueue.runQueued(async () => {
        currentActive += 1;
        if (currentActive > maxObservedActive) maxObservedActive = currentActive;
        await new Promise((r) => setTimeout(r, 30));
        currentActive -= 1;
        return 'ok';
      })
    );

    const results = await Promise.all(tasks);
    expect(results).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(maxObservedActive).toBeLessThanOrEqual(solverQueue.getStats().maxConcurrent);

    let killed = false;
    const fakeChild = {
      once: jest.fn(),
      kill: jest.fn(() => {
        killed = true;
      }),
    };
    solverQueue.registerChild(fakeChild);
    solverQueue.killAllChildren();
    expect(killed).toBe(true);
    expect(solverQueue.activeChildren.size).toBe(0);
  });

  it('supports async job creation, polling to completion, and job cancellation', async () => {
    const seeded = await seedDemoData();
    const loginRes = await request(app).post('/api/auth/login').send({
      email: seeded.adminUser.email,
      password: process.env.SEED_ADMIN_PASSWORD || 'Admin@12345',
    });
    expect(loginRes.statusCode).toBe(200);
    const auth = { Authorization: `Bearer ${loginRes.body.token}` };

    const startRes = await request(app)
      .post('/api/scheduler/jobs')
      .set(auth)
      .send({
        semesterId: seeded.semester._id,
        divisionIds: [seeded.divisions[0]._id],
      });

    expect(startRes.statusCode).toBe(202);
    expect(startRes.body.jobId).toBeDefined();

    let jobRes;
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      jobRes = await request(app)
        .get(`/api/scheduler/jobs/${startRes.body.jobId}`)
        .set(auth);
      expect(jobRes.statusCode).toBe(200);
      if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(jobRes.body.status)) {
        break;
      }
      await new Promise((r) => setTimeout(r, 200));
    }

    expect(jobRes.body.status).toBe('COMPLETED');
    expect(jobRes.body.result).toBeDefined();
    expect(jobRes.body.result.status).toBe('OPTIMAL');

    // Cancellation flow on a fresh job
    const cancelStart = await request(app)
      .post('/api/scheduler/jobs')
      .set(auth)
      .send({
        semesterId: seeded.semester._id,
        divisionIds: seeded.divisions.map((d) => d._id),
      });
    expect(cancelStart.statusCode).toBe(202);

    const cancelRes = await request(app)
      .post(`/api/scheduler/jobs/${cancelStart.body.jobId}/cancel`)
      .set(auth)
      .send({});
    expect(cancelRes.statusCode).toBe(200);
    expect(cancelRes.body.status).toBe('CANCELLED');
  }, 45000);
});
