const request = require('supertest');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../index');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const { Department } = require('../models/AcademicHierarchy');
const { Faculty, FacultyAvailability } = require('../models/Faculty');
const Timetable = require('../models/Timetable');
const { validateEnv, getJwtSecret } = require('../config/env');
const { seedInitialAdmin, migratePlaintextPasswords } = require('../scripts/seedAdmin');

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
  await User.deleteMany({});
  await RefreshToken.deleteMany({});
  await Department.deleteMany({});
  await Faculty.deleteMany({});
  await FacultyAvailability.deleteMany({});
  await Timetable.deleteMany({});
});

describe('Phase 1: Auth & Security', () => {
  describe('Env & JWT_SECRET Fail-Fast', () => {
    it('throws in production when JWT_SECRET is missing or weak', () => {
      const origEnv = process.env.NODE_ENV;
      const origSecret = process.env.JWT_SECRET;
      try {
        process.env.NODE_ENV = 'production';
        delete process.env.JWT_SECRET;
        expect(() => validateEnv()).toThrow(/JWT_SECRET/);

        process.env.JWT_SECRET = 'your_jwt_secret_here';
        expect(() => validateEnv()).toThrow(/JWT_SECRET/);

        process.env.JWT_SECRET = 'short';
        expect(() => validateEnv()).toThrow(/JWT_SECRET/);

        process.env.JWT_SECRET = 'a-very-strong-production-secret-key-1234';
        expect(() => validateEnv()).not.toThrow();
      } finally {
        process.env.NODE_ENV = origEnv;
        if (origSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = origSecret;
      }
    });
  });

  describe('Password Hashing & Migration', () => {
    it('hashes passwords with bcrypt in pre-save hook and verifies via matchPassword', async () => {
      const user = await User.create({
        name: 'Admin User',
        email: 'admin@college.edu',
        password: 'SuperSecretPassword1!',
        role: 'ADMIN',
      });

      const stored = await User.findById(user._id).select('+password');
      expect(stored.password).not.toBe('SuperSecretPassword1!');
      expect(stored.password).toMatch(/^\$2[aby]\$/);
      expect(await stored.matchPassword('SuperSecretPassword1!')).toBe(true);
      expect(await stored.matchPassword('wrong-password')).toBe(false);
    });

    it('migrates legacy plaintext passwords and seeds initial admin', async () => {
      await User.collection.insertOne({
        name: 'Legacy User',
        email: 'legacy@college.edu',
        password: 'plaintextPassword',
        role: 'FACULTY',
        isActive: true,
        createdAt: new Date(),
      });

      const migrated = await migratePlaintextPasswords();
      expect(migrated).toBe(1);

      const updated = await User.findOne({ email: 'legacy@college.edu' }).select('+password');
      expect(updated.password).toMatch(/^\$2[aby]\$/);
      expect(await updated.matchPassword('plaintextPassword')).toBe(true);

      const seeded = await seedInitialAdmin({ email: 'seeded-admin@college.edu', password: 'SeedPassword123!' });
      expect(seeded.created).toBe(true);
      expect(seeded.user.role).toBe('ADMIN');
    });
  });

  describe('Bootstrap Registration, Login, Refresh & Logout', () => {
    it('allows first-user bootstrap as ADMIN regardless of body.role, then enforces ADMIN-only register', async () => {
      const statusBefore = await request(app).get('/api/auth/bootstrap-status');
      expect(statusBefore.statusCode).toBe(200);
      expect(statusBefore.body.needsBootstrap).toBe(true);

      // First user tries passing role: 'FACULTY' -> forced to 'ADMIN'
      const firstRes = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'First Admin',
          email: 'first@college.edu',
          password: 'Password123!',
          role: 'FACULTY',
        });

      expect(firstRes.statusCode).toBe(201);
      expect(firstRes.body.role).toBe('ADMIN');
      expect(firstRes.body.token).toBeDefined();
      expect(firstRes.body.refreshToken).toBeDefined();

      // Verify short JWT expiry (<= 1 day, not 30d)
      const decoded = jwt.verify(firstRes.body.token, getJwtSecret());
      expect(decoded.exp - decoded.iat).toBeLessThanOrEqual(86400);

      const statusAfter = await request(app).get('/api/auth/bootstrap-status');
      expect(statusAfter.body.needsBootstrap).toBe(false);

      // Unauthenticated second registration fails with 401
      const unauthRes = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Hacker',
          email: 'hacker@college.edu',
          password: 'Password123!',
          role: 'ADMIN',
        });
      expect(unauthRes.statusCode).toBe(401);

      // Admin registers a FACULTY user
      const facRes = await request(app)
        .post('/api/auth/register')
        .set('Authorization', `Bearer ${firstRes.body.token}`)
        .send({
          name: 'Faculty User',
          email: 'faculty@college.edu',
          password: 'Password123!',
          role: 'FACULTY',
        });
      expect(facRes.statusCode).toBe(201);
      expect(facRes.body.role).toBe('FACULTY');

      // Non-ADMIN (FACULTY) cannot register new users (403)
      const nonAdminRes = await request(app)
        .post('/api/auth/register')
        .set('Authorization', `Bearer ${facRes.body.token}`)
        .send({
          name: 'Another User',
          email: 'another@college.edu',
          password: 'Password123!',
          role: 'ADMIN',
        });
      expect(nonAdminRes.statusCode).toBe(403);
    });

    it('logs in, refreshes token (with rotation), and revokes on logout', async () => {
      await User.create({
        name: 'Test Admin',
        email: 'login@college.edu',
        password: 'Password123!',
        role: 'ADMIN',
      });

      const badLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: 'login@college.edu', password: 'wrong' });
      expect(badLogin.statusCode).toBe(401);
      expect(badLogin.body.success).toBe(false);

      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'login@college.edu', password: 'Password123!' });
      expect(loginRes.statusCode).toBe(200);
      expect(loginRes.body.token).toBeDefined();
      expect(loginRes.body.refreshToken).toBeDefined();

      // Refresh
      const refreshRes = await request(app)
        .post('/api/auth/refresh')
        .send({ refreshToken: loginRes.body.refreshToken });
      expect(refreshRes.statusCode).toBe(200);
      expect(refreshRes.body.token).toBeDefined();
      expect(refreshRes.body.refreshToken).not.toBe(loginRes.body.refreshToken);

      // Reusing old rotated refresh token fails
      const reuseRes = await request(app)
        .post('/api/auth/refresh')
        .send({ refreshToken: loginRes.body.refreshToken });
      expect(reuseRes.statusCode).toBe(401);

      // Logout revokes current refresh token
      const logoutRes = await request(app)
        .post('/api/auth/logout')
        .set('Authorization', `Bearer ${refreshRes.body.token}`)
        .send({ refreshToken: refreshRes.body.refreshToken });
      expect(logoutRes.statusCode).toBe(200);

      const afterLogoutRefresh = await request(app)
        .post('/api/auth/refresh')
        .send({ refreshToken: refreshRes.body.refreshToken });
      expect(afterLogoutRefresh.statusCode).toBe(401);
    });
  });

  describe('authMiddleware.protect Edge Cases & Route RBAC', () => {
    it('returns 401 cleanly when user is deleted or Bearer token is empty', async () => {
      const user = await User.create({
        name: 'Temp User',
        email: 'temp@college.edu',
        password: 'Password123!',
        role: 'ADMIN',
      });
      const token = jwt.sign({ id: user._id, role: user.role }, getJwtSecret(), { expiresIn: '15m' });

      // Empty bearer token -> single 401 response without headers-sent crash
      const emptyBearer = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer ');
      expect(emptyBearer.statusCode).toBe(401);

      // Delete user -> 401
      await User.deleteOne({ _id: user._id });
      const deletedRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);
      expect(deletedRes.statusCode).toBe(401);
      expect(deletedRes.body.success).toBe(false);
    });

    it('protects previously unprotected routes and restricts FACULTY to own data read-only', async () => {
      const dept = await Department.create({ name: 'Computer Science', code: 'CSE' });
      const fac1 = await Faculty.create({ name: 'Prof One', employeeId: 'EMP1', departmentId: dept._id });
      const fac2 = await Faculty.create({ name: 'Prof Two', employeeId: 'EMP2', departmentId: dept._id });
      await FacultyAvailability.create({ facultyId: fac1._id, schedule: [] });
      await FacultyAvailability.create({ facultyId: fac2._id, schedule: [] });

      const facultyUser = await User.create({
        name: 'Prof One',
        email: 'prof1@college.edu',
        password: 'Password123!',
        role: 'FACULTY',
        facultyId: fac1._id,
      });
      const facToken = jwt.sign({ id: facultyUser._id, role: 'FACULTY' }, getJwtSecret(), { expiresIn: '15m' });

      // Unauthenticated requests to academic, faculty, config, scheduler -> 401
      expect((await request(app).get('/api/academic/departments')).statusCode).toBe(401);
      expect((await request(app).get('/api/faculty')).statusCode).toBe(401);
      expect((await request(app).get('/api/config')).statusCode).toBe(401);
      expect((await request(app).get('/api/scheduler/timetables')).statusCode).toBe(401);
      expect((await request(app).post('/api/scheduler/generate').send({})).statusCode).toBe(401);

      // FACULTY cannot write -> 403
      const facCreateDept = await request(app)
        .post('/api/academic/departments')
        .set('Authorization', `Bearer ${facToken}`)
        .send({ name: 'Math', code: 'MTH' });
      expect(facCreateDept.statusCode).toBe(403);

      // FACULTY sees only their own faculty record & availability
      const facList = await request(app)
        .get('/api/faculty')
        .set('Authorization', `Bearer ${facToken}`);
      expect(facList.statusCode).toBe(200);
      expect(facList.body).toHaveLength(1);
      expect(facList.body[0]._id).toBe(fac1._id.toString());

      const otherAvail = await request(app)
        .get(`/api/faculty/${fac2._id}/availability`)
        .set('Authorization', `Bearer ${facToken}`);
      expect(otherAvail.statusCode).toBe(403);

      const ownAvail = await request(app)
        .get(`/api/faculty/${fac1._id}/availability`)
        .set('Authorization', `Bearer ${facToken}`);
      expect(ownAvail.statusCode).toBe(200);
    });
  });

  describe('NoSQL Sanitizer, Zod Validation, 404 Handler & Request IDs', () => {
    it('strips $ and . keys from body and query (Express 5 safe) and sets X-Request-Id', async () => {
      const admin = await User.create({
        name: 'Admin',
        email: 'san@college.edu',
        password: 'Password123!',
        role: 'ADMIN',
      });
      const token = jwt.sign({ id: admin._id, role: 'ADMIN' }, getJwtSecret(), { expiresIn: '15m' });

      // Query param injection attempt + body $gt attempt
      const loginInjection = await request(app)
        .post('/api/auth/login?filter[$ne]=1&user.role=ADMIN')
        .send({ email: { $gt: '' }, password: 'Password123!' });
      // After sanitization, email becomes {} which fails Zod validation with 400 (not 500 or bypass!)
      expect(loginInjection.statusCode).toBe(400);
      expect(loginInjection.body.success).toBe(false);
      expect(loginInjection.body.error.code).toBe('VALIDATION_ERROR');
      expect(loginInjection.headers['x-request-id']).toBeDefined();

      // Verify $ and . keys stripped on valid endpoint
      const res = await request(app)
        .get('/api/academic/departments?isActive[$ne]=false&bad.key=1')
        .set('Authorization', `Bearer ${token}`);
      expect(res.statusCode).toBe(200);
    });

    it('returns consistent 404 from notFoundHandler for unknown routes', async () => {
      const res = await request(app).get('/api/does-not-exist-anywhere');
      expect(res.statusCode).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });
  });
});
