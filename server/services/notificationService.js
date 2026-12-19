const Notification = require('../models/Notification');
const User = require('../models/User');
const logger = require('../utils/logger');

async function maybeSendEmailStub(users, payload) {
  if (process.env.ENABLE_EMAIL_NOTIFICATIONS !== 'true') return;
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

async function notifyPublished(timetable) {
  const facIds = Array.from(
    new Set((timetable.entries || []).map((e) => e.facultyId).filter(Boolean).map(String))
  );

  const [facultyUsers, admins] = await Promise.all([
    facIds.length > 0
      ? User.find({ facultyId: { $in: facIds }, isActive: true }).select('_id').lean()
      : Promise.resolve([]),
    User.find({ role: 'ADMIN', isActive: true }).select('_id').lean(),
  ]);

  const adminIds = admins.map((a) => a._id);
  const facUserIds = facultyUsers.map((u) => u._id);

  await Promise.all([
    notifyUsers(facUserIds, {
      type: 'TIMETABLE_PUBLISHED',
      title: 'New Timetable Published',
      message: `Your teaching schedule has been updated (v${timetable.version ?? 1}).`,
      link: '/my-timetable',
      metadata: { timetableId: timetable._id, version: timetable.version },
    }),
    notifyUsers(adminIds, {
      type: 'TIMETABLE_PUBLISHED',
      title: 'Timetable Published',
      message: `Timetable v${timetable.version ?? 1} has been published.`,
      link: `/scheduler?id=${timetable._id}`,
      metadata: { timetableId: timetable._id, version: timetable.version },
    }),
  ]);
}

async function notifyImpactRequested(_affectedDepartmentIds, summaryMessage, metadata = {}) {
  const admins = await User.find({ role: 'ADMIN', isActive: true }).select('_id').lean();
  const recipientIds = admins.map((a) => a._id);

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
  notifyPublished,
  notifyImpactRequested,
};
