const fs = require('fs');
const path = require('path');
const os = require('os');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../index');
const { getJwtSecret } = require('../config/env');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const Timetable = require('../models/Timetable');
const { runSolverChildProcess } = require('../services/solverRunner');
const { seedInitialAdmin } = require('../scripts/seedAdmin');
const { seedDemoData } = require('../scripts/seedDemo');
const { generateCsv } = require('../services/exportService');

let mongoServer;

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
});

describe('Phase 3: Critical Security & Stability (TDD Suite)', () => {
  describe('1. solverRunner robustness & output/timeout hardening', () => {
    it('handles stdin EPIPE cleanly when python exits immediately, hides raw stderr/paths, caps output, and derives timeout from timeLimitSeconds', async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'solver-sec-'));
      const instantExitScript = path.join(tmpDir, 'instant_exit.py');
      const loudScript = path.join(tmpDir, 'loud.py');
      const sleepScript = path.join(tmpDir, 'sleep.py');

      fs.writeFileSync(
        instantExitScript,
        'import sys\nsys.stderr.write("Traceback: C:\\\\secret\\\\internal.py boom")\nsys.exit(1)\n'
      );
      fs.writeFileSync(
        loudScript,
        'import sys\nsys.stdout.write("A" * 5000)\nsys.stdout.flush()\n'
      );
      fs.writeFileSync(
        sleepScript,
        'import time\ntime.sleep(3)\n'
      );

      // 1a. Huge payload + instant exit -> stdin EPIPE must reject cleanly without raw stderr/path leak
      const hugeInput = { big: 'x'.repeat(250000), configuration: { days: [], periods: [], breaks: [] } };
      let exitErr;
      try {
        await runSolverChildProcess(hugeInput, null, instantExitScript);
      } catch (e) {
        exitErr = e;
      }
      expect(exitErr).toBeDefined();
      expect(exitErr.statusCode).toBe(500);
      const diagText = JSON.stringify(exitErr.diagnostics || []) + ' ' + exitErr.message;
      expect(diagText).not.toContain('C:\\secret\\internal.py');
      expect(diagText).not.toContain('Traceback:');

      // 1b. Stdout size cap
      const prevCap = process.env.MAX_SOLVER_OUTPUT_BYTES;
      process.env.MAX_SOLVER_OUTPUT_BYTES = '1024';
      let capErr;
      try {
        await runSolverChildProcess({ configuration: {} }, null, loudScript);
      } catch (e) {
        capErr = e;
      } finally {
        if (prevCap === undefined) delete process.env.MAX_SOLVER_OUTPUT_BYTES;
        else process.env.MAX_SOLVER_OUTPUT_BYTES = prevCap;
      }
      expect(capErr).toBeDefined();
      expect(capErr.diagnostics?.[0]?.code).toBe('SOLVER_OUTPUT_EXCEEDED');

      // 1c. Derived timeout from timeLimitSeconds + margin
      const prevMargin = process.env.SOLVER_TIMEOUT_MARGIN_MS;
      process.env.SOLVER_TIMEOUT_MARGIN_MS = '150';
      let timeoutErr;
      const t0 = Date.now();
      try {
        await runSolverChildProcess({ timeLimitSeconds: 0.1 }, null, sleepScript);
      } catch (e) {
        timeoutErr = e;
      } finally {
        if (prevMargin === undefined) delete process.env.SOLVER_TIMEOUT_MARGIN_MS;
        else process.env.SOLVER_TIMEOUT_MARGIN_MS = prevMargin;
      }
      const elapsed = Date.now() - t0;
      expect(timeoutErr).toBeDefined();
      expect(timeoutErr.statusCode).toBe(504);
      expect(elapsed).toBeLessThan(2000);

      fs.rmSync(tmpDir, { recursive: true, force: true });
    });
  });

  describe('2. CLI-only Admin Bootstrap & Seed Production Guards', () => {
    it('removes bootstrap-status endpoint and blocks public POST /api/auth/register even when User count is 0', async () => {
      const statusRes = await request(app).get('/api/auth/bootstrap-status');
      expect(statusRes.statusCode).toBe(404);

      const regRes = await request(app).post('/api/auth/register').send({
        name: 'First Hacker',
        email: 'hacker@college.edu',
        password: 'StrongPassword1!',
      });
      expect(regRes.statusCode).toBe(401);
    });

    it('requires SEED_ADMIN_EMAIL & SEED_ADMIN_PASSWORD (no defaults), enforces password policy, and is race-safe', async () => {
      await expect(seedInitialAdmin({ email: '', password: '' })).rejects.toThrow(/SEED_ADMIN_EMAIL/i);
      await expect(
        seedInitialAdmin({ email: 'admin@college.edu', password: 'weak' })
      ).rejects.toThrow(/password/i);

      const [r1, r2] = await Promise.all([
        seedInitialAdmin({ email: 'cliadmin@college.edu', password: 'StrongPassword1!' }),
        seedInitialAdmin({ email: 'cliadmin@college.edu', password: 'StrongPassword1!' }),
      ]);
      expect(r1.user.role).toBe('ADMIN');
      expect(r2.user.role).toBe('ADMIN');
      expect(await User.countDocuments({ role: 'ADMIN' })).toBe(1);
    });

    it('refuses seedDemoData when NODE_ENV=production unless ALLOW_DEMO_SEED=true', async () => {
      const origEnv = process.env.NODE_ENV;
      const origAllow = process.env.ALLOW_DEMO_SEED;
      try {
        process.env.NODE_ENV = 'production';
        delete process.env.ALLOW_DEMO_SEED;
        await expect(seedDemoData()).rejects.toThrow(/ALLOW_DEMO_SEED|production/i);
      } finally {
        process.env.NODE_ENV = origEnv;
        if (origAllow === undefined) delete process.env.ALLOW_DEMO_SEED;
        else process.env.ALLOW_DEMO_SEED = origAllow;
      }
    });
  });

  describe('3. docker-compose.yml secret enforcement', () => {
    it('requires MONGO_INITDB_ROOT_PASSWORD with no insecure fallback', () => {
      const composePath = path.resolve(__dirname, '../../docker-compose.yml');
      const content = fs.readFileSync(composePath, 'utf8');
      expect(content).not.toContain('changeme_mongo_pw');
      expect(content).toMatch(/MONGO_INITDB_ROOT_PASSWORD:\?/);
    });
  });

  describe('4. Refresh Token TTL & Reuse Detection', () => {
    it('has TTL index on RefreshToken.expiresAt and revokes all user tokens on refresh token reuse', async () => {
      const indexes = RefreshToken.schema.indexes();
      const ttlIdx = indexes.find(
        ([fields, opts]) => fields.expiresAt === 1 && opts && opts.expireAfterSeconds === 0
      );
      expect(ttlIdx).toBeDefined();

      const adminRes = await seedInitialAdmin({
        email: 'tokadmin@college.edu',
        password: 'StrongPassword1!',
      });
      expect(adminRes.user).toBeDefined();

      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'tokadmin@college.edu', password: 'StrongPassword1!' });
      expect(loginRes.statusCode).toBe(200);
      const tok1 = loginRes.body.refreshToken;

      const rotRes = await request(app)
        .post('/api/auth/refresh')
        .send({ refreshToken: tok1 });
      expect(rotRes.statusCode).toBe(200);
      const tok2 = rotRes.body.refreshToken;

      // Replay already-revoked tok1 -> detects reuse and revokes ALL tokens (including tok2)
      const replayRes = await request(app)
        .post('/api/auth/refresh')
        .send({ refreshToken: tok1 });
      expect(replayRes.statusCode).toBe(401);
      expect(replayRes.body.error?.code).toBe('TOKEN_REUSE_DETECTED');

      const afterReplayTok2 = await request(app)
        .post('/api/auth/refresh')
        .send({ refreshToken: tok2 });
      expect(afterReplayTok2.statusCode).toBe(401);
    });
  });

  describe('5. Rate Limiters, CSV Formula Escaping, ObjectId Validation & 5xx Redaction', () => {
    it('escapes formula injection characters (=, +, -, @, tab, CR) in CSV export', async () => {
      const sid = new mongoose.Types.ObjectId().toString();
      const fid = new mongoose.Types.ObjectId().toString();
      const rid = new mongoose.Types.ObjectId().toString();
      const did = new mongoose.Types.ObjectId().toString();
      const subId = new mongoose.Types.ObjectId().toString();

      const tt = {
        version: 1,
        status: 'DRAFT',
        entries: [
          {
            sessionId: sid,
            subjectId: subId,
            facultyId: fid,
            resourceId: rid,
            divisionId: did,
            day: 'Monday',
            startPeriodId: 'P1',
            periodIds: ['P1'],
            batchIds: ['@CMD'],
          },
        ],
      };
      const input = {
        configuration: { periods: [{ id: 'P1', startTime: '09:00', endTime: '10:00' }] },
        faculty: [{ id: fid, name: '=HYPERLINK("http://evil","Click")' }],
        resources: [{ id: rid, name: '+SUM(1,2)' }],
        subjects: [{ id: subId, name: '-2+3', code: '\tCS101' }],
        divisions: [{ id: did, name: '\rDiv A' }],
        sessions: [{ id: sid, type: 'THEORY' }],
      };

      const csv = await generateCsv(tt, input);
      expect(csv).toContain("'=HYPERLINK");
      expect(csv).toContain("'+SUM(1,2)");
      expect(csv).toContain("'-2+3");
      expect(csv).toContain("'\tCS101");
      expect(csv).toContain("'\rDiv A");
      expect(csv).toContain("'@CMD");
    });

    it('enforces per-IP cross-email auth rate limit when rate limit enabled', async () => {
      const orig = process.env.ENABLE_RATE_LIMIT_IN_TEST;
      const origIpMax = process.env.AUTH_IP_RATE_LIMIT_MAX;
      process.env.ENABLE_RATE_LIMIT_IN_TEST = 'true';
      process.env.AUTH_IP_RATE_LIMIT_MAX = '2';
      try {
        jest.resetModules();
        const { authIpLimiter, globalLimiter, expensiveLimiter } = require('../middleware/rateLimitMiddleware');
        expect(typeof authIpLimiter).toBe('function');
        expect(globalLimiter).toBeDefined();
        expect(expensiveLimiter).toBeDefined();

        // Exercise authIpLimiter across different emails from same IP
        const express = require('express');
        const miniApp = express();
        miniApp.use(express.json());
        miniApp.post('/login', authIpLimiter, (_req, res) => res.json({ ok: true }));

        expect((await request(miniApp).post('/login').send({ email: 'a@x.com' })).statusCode).toBe(200);
        expect((await request(miniApp).post('/login').send({ email: 'b@x.com' })).statusCode).toBe(200);
        const blocked = await request(miniApp).post('/login').send({ email: 'c@x.com' });
        expect(blocked.statusCode).toBe(429);
        expect(blocked.body.error?.code).toBe('RATE_LIMIT_EXCEEDED');
      } finally {
        if (orig === undefined) delete process.env.ENABLE_RATE_LIMIT_IN_TEST;
        else process.env.ENABLE_RATE_LIMIT_IN_TEST = orig;
        if (origIpMax === undefined) delete process.env.AUTH_IP_RATE_LIMIT_MAX;
        else process.env.AUTH_IP_RATE_LIMIT_MAX = origIpMax;
      }
    });

    it('returns 400 INVALID_ID for malformed ObjectId params and redacts 5xx messages in production', async () => {
      await seedInitialAdmin({ email: 'objadmin@college.edu', password: 'StrongPassword1!' });
      const login = await request(app)
        .post('/api/auth/login')
        .send({ email: 'objadmin@college.edu', password: 'StrongPassword1!' });
      const token = login.body.token;

      const badTt = await request(app)
        .get('/api/scheduler/timetables/not-a-valid-object-id')
        .set('Authorization', `Bearer ${token}`);
      expect(badTt.statusCode).toBe(400);
      expect(badTt.body.error?.code).toBe('INVALID_ID');

      const badExport = await request(app)
        .get('/api/export/timetable/not-an-id/csv')
        .set('Authorization', `Bearer ${token}`);
      expect(badExport.statusCode).toBe(400);
      expect(badExport.body.error?.code).toBe('INVALID_ID');

      // Production 5xx redaction via Timetable.findById mock error
      const spy = jest.spyOn(Timetable, 'findById').mockReturnValueOnce({
        lean: () => Promise.reject(new Error('SECRET_MONGO_INTERNAL_STACK')),
      });
      const origEnv = process.env.NODE_ENV;
      const origSecret = process.env.JWT_SECRET;
      process.env.JWT_SECRET = getJwtSecret();
      process.env.NODE_ENV = 'production';
      try {
        const res = await request(app)
          .get(`/api/scheduler/timetables/${new mongoose.Types.ObjectId().toString()}`)
          .set('Authorization', `Bearer ${token}`);
        expect(res.statusCode).toBe(500);
        expect(res.body.success).toBe(false);
        expect(JSON.stringify(res.body)).not.toContain('SECRET_MONGO_INTERNAL_STACK');
      } finally {
        process.env.NODE_ENV = origEnv;
        if (origSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = origSecret;
        spy.mockRestore();
      }
    });
  });
});
