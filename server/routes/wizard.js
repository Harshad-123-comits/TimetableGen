const express = require('express');
const router = express.Router();
const WizardSession = require('../models/WizardSession');
const { protect, authorize } = require('../middleware/authMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const { sendError } = require('../middleware/errorMiddleware');
const { wizardSessionSaveSchema } = require('../utils/schemas');

const ALLOWED_TYPES = ['WEEKLY', 'UPDATE', 'EXAM'];

// List active wizard sessions for the authenticated user (optionally filtered by ?type=WEEKLY)
router.get('/', protect, authorize('ADMIN', 'HOD'), async (req, res, next) => {
  try {
    const { type } = req.query;
    const filter = { userId: req.user._id };
    if (type) {
      const normalized = String(type).toUpperCase();
      if (!ALLOWED_TYPES.includes(normalized)) {
        return sendError(res, 400, 'INVALID_WIZARD_TYPE', 'Invalid wizard type');
      }
      filter.type = normalized;
      const session = await WizardSession.findOne(filter).lean();
      return res.json(session || null);
    }

    const sessions = await WizardSession.find(filter).sort({ updatedAt: -1 }).lean();
    return res.json(sessions);
  } catch (err) {
    return next(err);
  }
});

// Get a specific wizard session by ID (must belong to current user)
router.get('/:id', protect, authorize('ADMIN', 'HOD'), async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!/^[0-9a-fA-F]{24}$/.test(id)) {
      const upper = id.toUpperCase();
      if (ALLOWED_TYPES.includes(upper)) {
        const byType = await WizardSession.findOne({ userId: req.user._id, type: upper }).lean();
        return res.json(byType || null);
      }
      return sendError(res, 400, 'INVALID_ID', 'Invalid wizard session id');
    }

    const session = await WizardSession.findOne({ _id: id, userId: req.user._id }).lean();
    if (!session) {
      return sendError(res, 404, 'NOT_FOUND', 'Wizard session not found');
    }
    return res.json(session);
  } catch (err) {
    return next(err);
  }
});

// Upsert wizard session by type (WEEKLY | UPDATE | EXAM)
router.put(
  '/:type',
  protect,
  authorize('ADMIN', 'HOD'),
  validate(wizardSessionSaveSchema),
  async (req, res, next) => {
    try {
      const type = String(req.params.type).toUpperCase();
      const { currentStep, context, stepData, status } = req.body;

      const update = {
        ...(currentStep !== undefined ? { currentStep } : {}),
        ...(context !== undefined ? { context } : {}),
        ...(stepData !== undefined ? { stepData } : {}),
        ...(status !== undefined ? { status } : { status: 'IN_PROGRESS' }),
      };

      const session = await WizardSession.findOneAndUpdate(
        { userId: req.user._id, type },
        { $set: update, $setOnInsert: { userId: req.user._id, type } },
        { upsert: true, returnDocument: 'after', runValidators: true }
      ).lean();

      return res.json(session);
    } catch (err) {
      return next(err);
    }
  }
);

// Reset / delete wizard session for the authenticated user by type
router.delete('/:type', protect, authorize('ADMIN', 'HOD'), async (req, res, next) => {
  try {
    const type = String(req.params.type).toUpperCase();
    if (!ALLOWED_TYPES.includes(type)) {
      return sendError(res, 400, 'INVALID_WIZARD_TYPE', 'Invalid wizard type');
    }

    await WizardSession.deleteOne({ userId: req.user._id, type });
    return res.json({ success: true, message: 'Wizard session cleared' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
