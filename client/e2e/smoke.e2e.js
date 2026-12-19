import { test, expect } from '@playwright/test';
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const API_PORT = 5069;
const API_BASE = `http://127.0.0.1:${API_PORT}`;

let apiProc;

async function startIsolatedApiServer() {
  const bootScript = `
    process.env.NODE_ENV = 'test';
    process.env.PORT = '${API_PORT}';
    process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/timetable_pw_smoke';
    process.env.JWT_SECRET = 'playwright_smoke_test_jwt_secret_at_least_32_chars';
    process.env.CLIENT_URL = 'http://127.0.0.1:5179';
    const path = require('path');
    const mongoose = require(path.join(${JSON.stringify(ROOT)}, 'server/node_modules/mongoose'));
    const { MongoMemoryServer } = require(path.join(${JSON.stringify(ROOT)}, 'server/node_modules/mongodb-memory-server'));
    const app = require(path.join(${JSON.stringify(ROOT)}, 'server/index'));
    const { seedDemoData } = require(path.join(${JSON.stringify(ROOT)}, 'server/scripts/seedDemo'));
    (async () => {
      let memServer = null;
      try {
        await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 2000 });
      } catch {
        memServer = await MongoMemoryServer.create();
        await mongoose.connect(memServer.getUri());
      }
      await seedDemoData();
      const srv = app.listen(${API_PORT}, '127.0.0.1', () => {
        console.log('PW_API_READY');
      });
      const cleanup = async () => {
        if (!memServer) await mongoose.connection.dropDatabase().catch(() => {});
        await mongoose.disconnect().catch(() => {});
        if (memServer) await memServer.stop().catch(() => {});
        srv.close(() => process.exit(0));
      };
      process.on('SIGTERM', cleanup);
      process.on('SIGINT', cleanup);
    })().catch((e) => { console.error(e); process.exit(1); });
  `;

  apiProc = spawn(process.execPath, ['-e', bootScript], {
    cwd: path.join(ROOT, 'server'),
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Isolated API server timed out starting')), 25000);
    let logs = '';
    apiProc.stdout.on('data', (d) => {
      logs += d.toString();
      if (logs.includes('PW_API_READY')) {
        clearTimeout(timer);
        resolve();
      }
    });
    apiProc.stderr.on('data', (d) => {
      logs += d.toString();
    });
    apiProc.on('close', (code) => {
      if (!logs.includes('PW_API_READY')) {
        clearTimeout(timer);
        reject(new Error(`API server exited early (${code}): ${logs}`));
      }
    });
  });
}

async function attachApiProxyAndErrorListeners(page) {
  const consoleErrors = [];
  const pageErrors = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const targetUrl = `${API_BASE}${url.pathname}${url.search}`;
    const headers = { ...req.headers() };
    delete headers.host;
    delete headers['content-length'];

    try {
      const resp = await fetch(targetUrl, {
        method: req.method(),
        headers,
        body: req.postDataBuffer() || undefined,
      });
      const bodyBuffer = Buffer.from(await resp.arrayBuffer());
      const outHeaders = {};
      resp.headers.forEach((v, k) => {
        if (k.toLowerCase() !== 'content-encoding') outHeaders[k] = v;
      });
      await route.fulfill({
        status: resp.status,
        headers: outHeaders,
        body: bodyBuffer,
      });
    } catch (err) {
      await route.abort('failed');
      consoleErrors.push(`Proxy error for ${targetUrl}: ${err.message}`);
    }
  });

  return { consoleErrors, pageErrors };
}

test.describe('Phase 0 Browser Smoke Test', () => {
  test.beforeAll(async () => {
    await startIsolatedApiServer();
  });

  test.afterAll(async () => {
    if (apiProc && !apiProc.killed) {
      apiProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 800));
    }
  });

  test('login, Master Data, Weekly wizard to publish, Update flow, and Faculty view with zero console errors', async ({ page }) => {
    const { consoleErrors, pageErrors } = await attachApiProxyAndErrorListeners(page);

    // 1. Login as Admin
    await page.goto('/login');
    await page.fill('#auth-email', 'admin@timetablegen.local');
    await page.fill('#auth-password', 'Admin@12345');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');

    // 2. Visit Master Data Hub
    await page.goto('/master-data');
    await expect(page.getByText(/Master Data/i).first()).toBeVisible();
    await expect(page.getByText(/College Timings|Setup Completeness/i).first()).toBeVisible();

    // 3. Weekly Wizard: Context -> Data Summary -> Constraints -> Pre-check -> Generate -> Review -> Request Approval
    await page.goto('/timetables/weekly/new');
    const selects = page.locator('select');
    await expect(selects.first()).toBeVisible();
    await selects.nth(0).selectOption({ label: '2026-27' });
    await selects.nth(1).selectOption({ label: 'Semester 5' });
    await selects.nth(2).selectOption({ label: 'Computer Science & Engineering (CSE)' });
    await page.getByText('Division A', { exact: true }).click();
    await page.getByRole('button', { name: /^Next$/i }).click();

    // Step 2: Data Summary -> Next
    await expect(page.getByText('Stored Master Data Summary')).toBeVisible();
    await page.getByRole('button', { name: /^Next$/i }).click();

    // Step 3: Constraints -> Next
    await page.getByRole('button', { name: /^Next$/i }).click();

    // Step 4: Pre-check -> Next
    await expect(page.getByText(/Pre-check Passed/i)).toBeVisible();
    await page.getByRole('button', { name: /^Next$/i }).click();

    // Step 5: Generate -> Start Generation -> Next
    await page.getByRole('button', { name: /Start Generation/i }).click();
    await expect(page.getByText(/Timetable generated successfully|COMPLETED/i).first()).toBeVisible({ timeout: 45000 });
    await page.getByRole('button', { name: /^Next$/i }).click();

    // Step 6: Review -> Request Approval
    await expect(page.getByRole('button', { name: /Request Approval/i })).toBeVisible();
    await page.getByRole('button', { name: /Request Approval/i }).click();
    await expect(page.getByText(/APPROVAL_REQUESTED|Approval requested/i).first()).toBeVisible({ timeout: 15000 });

    // Login as CSE HOD to Approve
    await page.getByRole('button', { name: /Logout/i }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.fill('#auth-email', 'hod@timetablegen.local');
    await page.fill('#auth-password', 'Hod@12345');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');
    await page.goto('/approvals');
    await expect(page.getByRole('button', { name: /^Approve$/i }).first()).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: /^Approve$/i }).first().click();
    await expect(page.getByText(/Timetable approved/i).first()).toBeVisible({ timeout: 15000 });

    // Login as Admin to Publish on /timetables
    await page.getByRole('button', { name: /Logout/i }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.fill('#auth-email', 'admin@timetablegen.local');
    await page.fill('#auth-password', 'Admin@12345');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');
    await page.goto('/timetables');
    await expect(page.getByRole('button', { name: /^Publish$/i }).first()).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: /^Publish$/i }).first().click();
    await expect(page.getByText(/Timetable published/i).first()).toBeVisible({ timeout: 15000 });

    // 4. Update Existing Flow -> Create Draft v+1 -> Validate
    await page.goto('/timetables/update');
    const updSelects = page.locator('select');
    await expect(updSelects.first()).toBeVisible();
    await updSelects.nth(0).selectOption({ label: '2026-27' });
    await updSelects.nth(1).selectOption({ label: 'Semester 5' });
    await updSelects.nth(2).selectOption({ label: 'Computer Science & Engineering (CSE)' });
    await page.getByText('Division C (2nd Year)', { exact: true }).click();
    await page.getByRole('button', { name: /^Next$/i }).click();
    await expect(page.getByRole('button', { name: /Create Draft v2 & Edit/i })).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: /Create Draft v2 & Edit/i }).click();
    await expect(page.getByRole('button', { name: /Division/i }).first()).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: /^Next$/i }).click();
    await expect(page.getByText(/Draft Validated & Solver-Feasible/i)).toBeVisible({ timeout: 30000 });

    // 5. Faculty View (/my-timetable)
    await page.getByRole('button', { name: /Logout/i }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.fill('#auth-email', 'faculty@timetablegen.local');
    await page.fill('#auth-password', 'Faculty@12345');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/');
    await page.goto('/my-timetable');
    await expect(page.getByText(/My Timetable/i).first()).toBeVisible({ timeout: 15000 });

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
