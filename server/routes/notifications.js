const express = require('express');
const router = express.Router();
const Notification = require('../models/Notification');
const { protect } = require('../middleware/authMiddleware');
const { validateObjectId } = require('../middleware/validateObjectId');
const { sendError } = require('../middleware/errorMiddleware');

router.param('id', validateObjectId('id'));

router.get('/', protect, async (req, res, next) => {
  try {
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 30));
    const [items, unreadCount] = await Promise.all([
      Notification.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(limit).lean(),
      Notification.countDocuments({ userId: req.user._id, read: false }),
    ]);
    return res.json({ items, unreadCount });
  } catch (err) {
    return next(err);
  }
});

router.patch('/read-all', protect, async (req, res, next) => {
  try {
    await Notification.updateMany(
      { userId: req.user._id, read: false },
      { $set: { read: true, readAt: new Date() } }
    );
    return res.json({ success: true });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/read', protect, async (req, res, next) => {
  try {
    const updated = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      { $set: { read: true, readAt: new Date() } },
      { returnDocument: 'after' }
    ).lean();
    if (!updated) {
      return sendError(res, 404, 'NOT_FOUND', 'Notification not found');
    }
    return res.json(updated);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
