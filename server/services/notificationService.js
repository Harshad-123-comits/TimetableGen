const Notification = require('../models/Notification');
const User = require('../models/User');
const { Department } = require('../models/AcademicHierarchy');
const { resolveUserDepartmentIds } = require('../utils/departmentScope');
const logger = require('../utils/logger');

async function findHodsForDepartmentIds(departmentIds = []) {
  const targetSet = new Set(departmentIds.filter(Boolean).map(String));
  const hods = await User.find({ role: 'HOD', isActive: true }).select('_id email department').lean();
  if (targetSet.size === 0) return hods;

  const matched = [];
  for (const h of hods) {
    if (!h.department) continue;
    const resolved = await resolveUserDepartmentIds(h.department);
    if (resolved.some((id) => targetSet.has(String(id)))) {
      matched.push(h);
    }
  }
  return matched;
}

async function maybeSendEmailStub(users, payload) {
  if (process.env.ENABLE_EMAIL_NOTIFICATIONS !== 'true') return;
  // Non-blocking optional email log hook (no external SMTP dependency required)
  logger.info(
    { recipients: users.map((u) => u.email).filter(Boolean), title: payload.title },
    'Optional email notification dispatched'
  );
}

async function notifyUsers(userIds, payload) {
  const uniqueIds = Array.from(new Set((userIds || []).filter(Boolean).map(String)));
  if (uniqueIds.length === 0) return [];

  const docs = uniqueIds.map((uid) => ({
    userId: uid,
    type: payload.type || 'GENERAL',
    title: payload.title,
    message: payload.message,
    link: payload.link,
    metadata: payload.metadata,
  }));

  const created = await Notification.insertMany(docs);
  if (process.env.ENABLE_EMAIL_NOTIFICATIONS === 'true') {
    const users = await User.find({ _id: { $in: uniqueIds } }).select('email').lean();
    maybeSendEmailStub(users, payload).catch(() => {});
  }
  return created;
}

async function notifyApprovalRequested(timetable) {
  const deptId = timetable?.academicContext?.departmentId;
  const dept = deptId ? await Department.findById(deptId).select('name code').lean() : null;
  const hods = await findHodsForDepartmentIds(deptId ? [deptId] : []);
  const admins = await User.find({ role: 'ADMIN', isActive: true }).select('_id').lean();
  const recipientIds = [...hods.map((h) => h._id), ...admins.map((a) => a._id)];

  return notifyUsers(recipientIds, {
    type: 'APPROVAL_REQUESTED',
    title: 'Timetable Approval Requested',
    message: `${dept?.name || 'Department'} timetable v${timetable.version ?? 1} is awaiting your approval.`,
    link: '/approvals',
    metadata: { timetableId: timetable._id, version: timetable.version },
  });
}

async function notifyApprovalDecision(timetable, decision, reason = '') {
  const admins = await User.find({ role: 'ADMIN', isActive: true }).select('_id').lean();
  const recipients = [
    timetable.createdBy,
    timetable.approvalRequestedBy,
    ...admins.map((a) => a._id),
  ];

  const isApproved = decision === 'APPROVED';
  return notifyUsers(recipients, {
    type: isApproved ? 'TIMETABLE_APPROVED' : 'TIMETABLE_REJECTED',
    title: isApproved ? 'Timetable Approved' : 'Timetable Rejected',
    message: isApproved
      ? `Timetable v${timetable.version ?? 1} was approved and is ready to publish.`
      : `Timetable v${timetable.version ?? 1} was rejected: ${reason || 'No reason provided'}`,
    link: isApproved ? `/timetables?status=APPROVED` : `/timetables/weekly/new?step=6&timetableId=${timetable._id}`,
    metadata: { timetableId: timetable._id, version: timetable.version, reason },
  });
}

async function notifyPublished(timetable) {
  const facIds = Array.from(
    new Set((timetable.entries || []).map((e) => e.facultyId).filter(Boolean).map(String))
  );
  const deptId = timetable?.academicContext?.departmentId;

  const [facultyUsers, admins, hods] = await Promise.all([
    facIds.length > 0
      ? User.find({ facultyId: { $in: facIds }, isActive: true }).select('_id').lean()
      : Promise.resolve([]),
    User.find({ role: 'ADMIN', isActive: true }).select('_id').lean(),
    findHodsForDepartmentIds(deptId ? [deptId] : []),
  ]);

  const adminAndHodIds = [...admins.map((a) => a._id), ...hods.map((h) => h._id)];
  const facUserIds = facultyUsers.map((u) => u._id);

  await Promise.all([
    notifyUsers(facUserIds, {
      type: 'TIMETABLE_PUBLISHED',
      title: 'New Timetable Published',
      message: `Your teaching schedule has been updated (v${timetable.version ?? 1}).`,
      link: '/my-timetable',
      metadata: { timetableId: timetable._id, version: timetable.version },
    }),
    notifyUsers(adminAndHodIds, {
      type: 'TIMETABLE_PUBLISHED',
      title: 'Timetable Published',
      message: `Timetable v${timetable.version ?? 1} has been published.`,
      link: `/scheduler?id=${timetable._id}`,
      metadata: { timetableId: timetable._id, version: timetable.version },
    }),
  ]);
}

async function notifyImpactRequested(affectedDepartmentIds, summaryMessage, metadata = {}) {
  const hods = await findHodsForDepartmentIds(affectedDepartmentIds);
  const admins = await User.find({ role: 'ADMIN', isActive: true }).select('_id').lean();
  const recipientIds = [...hods.map((h) => h._id), ...admins.map((a) => a._id)];

  return notifyUsers(recipientIds, {
    type: 'IMPACT_CHANGE_REQUESTED',
    title: 'Cross-Department Timetable Impact Review',
    message: summaryMessage,
    link: '/impact-report',
    metadata,
  });
}

module.exports = {
  notifyUsers,
  notifyApprovalRequested,
  notifyApprovalDecision,
  notifyPublished,
  notifyImpactRequested,
};
