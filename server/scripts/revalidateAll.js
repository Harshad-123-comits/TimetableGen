const dotenv = require('dotenv');
const path = require('path');
const mongoose = require('mongoose');
const Timetable = require('../models/Timetable');
const { buildSchedulerInput } = require('../services/schedulerService');
const { validateTimetableHardened } = require('../services/timetableValidator');

async function revalidateAllTimetables() {
  const timetables = await Timetable.find({ status: { $ne: 'ARCHIVED' } }).sort({ createdAt: -1 }).lean();
  const report = {
    total: timetables.length,
    passed: 0,
    failed: 0,
    results: [],
  };

  for (const tt of timetables) {
    const label = `${tt._id} (${tt.status} v${tt.version || 1}${tt.sourceLabel ? ` - ${tt.sourceLabel}` : ''})`;
    if (tt.status === 'INFEASIBLE') {
      report.results.push({ id: tt._id, status: tt.status, ok: true, skipped: true, reason: 'Infeasible status shell' });
      continue;
    }

    try {
      const ctx = {
        semesterId: tt.academicContext?.semesterId,
        departmentId: tt.academicContext?.departmentId,
        divisionIds: tt.academicContext?.divisionIds || [],
      };
      const schedulerInput = await buildSchedulerInput(ctx, {
        configurationSnapshot: tt.configurationSnapshot,
        excludeTimetableId: tt._id,
      });

      const isPartial = Boolean(tt.isFixed || tt.status === 'EXTERNAL_FIXED');
      validateTimetableHardened(
        { status: tt.status, timetable: tt.entries || [] },
        schedulerInput,
        { allowPartialSessions: isPartial }
      );
      report.passed += 1;
      report.results.push({ id: tt._id, status: tt.status, version: tt.version, ok: true, label });
    } catch (err) {
      report.failed += 1;
      report.results.push({
        id: tt._id,
        status: tt.status,
        version: tt.version,
        ok: false,
        code: err.code || 'VALIDATION_ERROR',
        reason: err.message,
        label,
      });
    }
  }

  return report;
}

async function main() {
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/timetable';
  await mongoose.connect(uri);
  try {
    const report = await revalidateAllTimetables();
    console.log(`Revalidated ${report.total} timetable(s): ${report.passed} passed, ${report.failed} failed`);
    for (const r of report.results) {
      if (r.skipped) {
        console.log(`  [SKIP] ${r.id} (${r.status}) - ${r.reason}`);
      } else if (r.ok) {
        console.log(`  [PASS] ${r.label}`);
      } else {
        console.log(`  [FAIL] ${r.label} -> [${r.code}] ${r.reason}`);
      }
    }
    if (report.failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('revalidate:all failed:', err.message);
    process.exit(1);
  });
}

module.exports = { revalidateAllTimetables };
