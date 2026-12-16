const request = require('supertest');
const mongoose = require('mongoose');
const path = require('path');
const { spawn } = require('child_process');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../index');
const serverPkg = require('../package.json');
const { seedDemoData } = require('../scripts/seedDemo');
const { buildSchedulerInput } = require('../services/schedulerService');

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe('Phase 6: Data Model, Pagination, Package Hygiene & Demo Seed E2E Solver', () => {
  it('keeps mongodb-memory-server out of production dependencies', () => {
    expect(serverPkg.dependencies['mongodb-memory-server']).toBeUndefined();
    expect(serverPkg.devDependencies['mongodb-memory-server']).toBeDefined();
  });

  it('seeds a complete demo college and solves both divisions end-to-end with zero conflicts', async () => {
    const seeded = await seedDemoData();

    const loginRes = await request(app).post('/api/auth/login').send({
      email: seeded.adminUser.email,
      password: process.env.SEED_ADMIN_PASSWORD || 'Admin@12345',
    });
    expect(loginRes.statusCode).toBe(200);
    const auth = { Authorization: `Bearer ${loginRes.body.token}` };

    // Verify pagination works across list endpoints
    const facPage = await request(app).get('/api/faculty?page=1&limit=2').set(auth);
    expect(facPage.statusCode).toBe(200);
    expect(facPage.body.items).toHaveLength(2);
    expect(facPage.body.total).toBe(6);

    const subPage = await request(app).get('/api/subject?page=1&limit=3').set(auth);
    expect(subPage.statusCode).toBe(200);
    expect(subPage.body.items).toHaveLength(3);

    const resPage = await request(app).get('/api/resources?page=1&limit=2').set(auth);
    expect(resPage.statusCode).toBe(200);
    expect(resPage.body.items).toHaveLength(2);

    // Solve both divisions together using real buildSchedulerInput -> Python CP-SAT
    const schedulerInput = await buildSchedulerInput({
      semesterId: seeded.semester._id,
      divisionIds: seeded.divisions.map((d) => d._id),
    });
    expect(schedulerInput.sessions.length).toBeGreaterThan(20);

    const pythonExe =
      process.env.PYTHON_EXECUTABLE ||
      (process.platform === 'win32'
        ? path.join(__dirname, '../../scheduler/venv/Scripts/python.exe')
        : path.join(__dirname, '../../scheduler/venv/bin/python'));
    const scriptPath = path.join(__dirname, '../../scheduler/main.py');

    const solverResult = await new Promise((resolve, reject) => {
      const proc = spawn(pythonExe, [scriptPath]);
      let out = '';
      let err = '';
      proc.stdout.on('data', (d) => { out += d.toString(); });
      proc.stderr.on('data', (d) => { err += d.toString(); });
      proc.on('close', () => {
        try {
          resolve(JSON.parse(out));
        } catch (e) {
          reject(new Error(`Solver output parse error: ${err || out}`));
        }
      });
      proc.stdin.write(JSON.stringify(schedulerInput));
      proc.stdin.end();
    });

    expect(['OPTIMAL', 'FEASIBLE']).toContain(solverResult.status);
    expect(solverResult.timetable.length).toBe(schedulerInput.sessions.length);
  }, 20000);
});
