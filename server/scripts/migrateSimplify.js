const dotenv = require('dotenv');
const path = require('path');
const mongoose = require('mongoose');
const User = require('../models/User');
const Timetable = require('../models/Timetable');
const TimetableAuditLog = require('../models/TimetableAuditLog');
const ImpactReport = require('../models/ImpactReport');
const WizardSession = require('../models/WizardSession');

/**
 * Idempotently migrates legacy HOD / Exam / approval workflow data to the
 * simplified ADMIN + FACULTY lifecycle:
 * - User.role === 'HOD' -> 'ADMIN'
 * - Timetable.status in ['APPROVAL_REQUESTED', 'APPROVED', 'REJECTED'] -> 'DRAFT'
 *   (preserving rejectionReason inside TimetableAuditLog if not already recorded)
 * - ImpactReport.status === 'PENDING_HOD_APPROVALS' -> 'READY_TO_APPLY'
 * - Deletes WizardSession records with type === 'EXAM'
 */
async function migrateSimplify({ dryRun = false } = {}) {
  const hodUsers = await User.find({ role: 'HOD' })
    .select('email name department')
    .sort({ email: 1 })
    .lean();
  const hodUsersToPromote = hodUsers.map((u) => ({
    email: u.email,
    name: u.name,
    department: u.department || null,
  }));

  const legacyTimetables = await Timetable.find({
    status: { $in: ['APPROVAL_REQUESTED', 'APPROVED', 'REJECTED'] },
  }).lean();

  const timetableChanges = legacyTimetables.map((tt) => ({
    timetableId: tt._id.toString(),
    version: tt.version || 1,
    fromStatus: tt.status,
    toStatus: 'DRAFT',
    ...(tt.status === 'REJECTED' && tt.rejectionReason ? { rejectionReason: tt.rejectionReason } : {}),
  }));

  const pendingImpactReports = await ImpactReport.find({
    status: 'PENDING_HOD_APPROVALS',
  })
    .select('_id status sourceTimetableId')
    .lean();

  const impactChanges = pendingImpactReports.map((rep) => ({
    impactReportId: rep._id.toString(),
    fromStatus: rep.status,
    toStatus: 'READY_TO_APPLY',
  }));

  const examWizardCount = await WizardSession.countDocuments({ type: 'EXAM' });

  if (dryRun) {
    return {
      dryRun: true,
      hodUsersToPromote,
      timetableChanges,
      impactReportsToUpdate: impactChanges.length,
      impactChanges,
      examWizardSessionsToDelete: examWizardCount,
    };
  }

  const userRes = await User.updateMany(
    { role: 'HOD' },
    { $set: { role: 'ADMIN' } }
  );

  let rejectionAuditLogsPreserved = 0;
  for (const tt of legacyTimetables) {
    if (tt.status === 'REJECTED' && tt.rejectionReason) {
      const existing = await TimetableAuditLog.findOne({
        timetableId: tt._id,
        action: 'REJECTED',
        'details.reason': tt.rejectionReason,
      }).lean();
      if (!existing) {
        await TimetableAuditLog.create({
          timetableId: tt._id,
          version: tt.version || 1,
          userId: tt.rejectedBy || null,
          action: 'REJECTED',
          oldStatus: tt.status,
          newStatus: 'DRAFT',
          details: {
            reason: tt.rejectionReason,
            migratedBy: 'migrate:simplify',
          },
        });
        rejectionAuditLogsPreserved += 1;
      }
    }
  }

  let timetablesConverted = 0;
  if (legacyTimetables.length > 0) {
    const ttRes = await Timetable.updateMany(
      { _id: { $in: legacyTimetables.map((t) => t._id) } },
      { $set: { status: 'DRAFT' } }
    );
    timetablesConverted = ttRes.modifiedCount || 0;
  }

  const impactRes = await ImpactReport.updateMany(
    { status: 'PENDING_HOD_APPROVALS' },
    { $set: { status: 'READY_TO_APPLY' } }
  );

  const wizardRes = await WizardSession.deleteMany({ type: 'EXAM' });

  return {
    hodUsersConverted: userRes.modifiedCount || 0,
    timetablesConverted,
    rejectionAuditLogsPreserved,
    impactReportsUpdated: impactRes.modifiedCount || 0,
    examWizardSessionsDeleted: wizardRes.deletedCount || 0,
  };
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/timetable';
  await mongoose.connect(uri);
  try {
    const summary = await migrateSimplify({ dryRun });
    if (dryRun) {
      console.log('migrate:simplify --dry-run (no database writes made):');
      console.log('HOD users that would become ADMIN (review and demote anyone who should be FACULTY):');
      if (summary.hodUsersToPromote.length === 0) {
        console.log('  (none)');
      } else {
        for (const u of summary.hodUsersToPromote) {
          console.log(`  - ${u.email} | ${u.name} | department=${u.department || 'N/A'} (HOD -> ADMIN)`);
        }
      }
      console.log('Timetable status changes:');
      for (const tc of summary.timetableChanges) {
        console.log(`  - Timetable ${tc.timetableId} v${tc.version}: ${tc.fromStatus} -> ${tc.toStatus}`);
      }
      console.log('ImpactReport status changes:');
      for (const ic of summary.impactChanges) {
        console.log(`  - ImpactReport ${ic.impactReportId}: ${ic.fromStatus} -> ${ic.toStatus}`);
      }
      console.log(`EXAM WizardSessions that would be deleted: ${summary.examWizardSessionsToDelete}`);
    } else {
      console.log('migrate:simplify completed:', JSON.stringify(summary));
    }
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('migrate:simplify failed:', err.message);
    process.exit(1);
  });
}

module.exports = { migrateSimplify };
