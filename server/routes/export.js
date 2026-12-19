const express = require('express');
const router = express.Router();
const Timetable = require('../models/Timetable');
const { Subject } = require('../models/Subject');
const { protect, authorize } = require('../middleware/authMiddleware');
const { validateObjectId } = require('../middleware/validateObjectId');
const { buildSchedulerInput } = require('../services/schedulerService');
const { generateCsv, generatePdf } = require('../services/exportService');
const { computeAnalytics } = require('../services/analyticsService');

router.param('id', validateObjectId('id'));

// Middleware to load and validate timetable access
const loadTimetable = async (req, res, next) => {
  try {
    const timetable = await Timetable.findById(req.params.id);
    if (!timetable) return res.status(404).json({ message: 'Timetable not found' });

    if (req.user && req.user.role === 'FACULTY') {
      if (timetable.status !== 'PUBLISHED') {
        return res.status(403).json({
          success: false,
          error: { code: 'FORBIDDEN', message: 'Faculty can only export published timetables' },
        });
      }
      if (!req.user.facultyId) {
        return res.status(403).json({
          success: false,
          error: { code: 'FORBIDDEN', message: 'Faculty profile not linked' },
        });
      }
      const facultyIdStr = req.user.facultyId.toString();
      const filteredObj = timetable.toObject();
      filteredObj.entries = filteredObj.entries.filter(
        (e) => e.facultyId && e.facultyId.toString() === facultyIdStr
      );
      req.timetable = filteredObj;
      return next();
    }

    req.timetable = timetable;
    next();
  } catch (error) {
    return next(error);
  }
};

const enrichSubjectsIfNeeded = async (schedulerInput) => {
  if (!schedulerInput.subjects) {
    const subs = await Subject.find({ isActive: true }).select('name code').lean();
    schedulerInput.subjects = subs.map((s) => ({
      id: s._id.toString(),
      name: s.name,
      code: s.code,
    }));
  }
  return schedulerInput;
};

router.get('/timetable/:id/csv', protect, loadTimetable, async (req, res, next) => {
  try {
    const schedulerInput = await enrichSubjectsIfNeeded(
      await buildSchedulerInput(req.timetable.academicContext, {
        configurationSnapshot: req.timetable.configurationSnapshot,
        excludeTimetableId: req.timetable._id,
      })
    );
    const { view, entityId } = req.query;
    const csvContent = await generateCsv(req.timetable, schedulerInput, { view, entityId });
    
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=timetable-${req.timetable._id}.csv`);
    res.status(200).send(csvContent);
  } catch (error) {
    return next(error);
  }
});

router.get('/timetable/:id/pdf', protect, loadTimetable, async (req, res, next) => {
  try {
    const schedulerInput = await enrichSubjectsIfNeeded(
      await buildSchedulerInput(req.timetable.academicContext, {
        configurationSnapshot: req.timetable.configurationSnapshot,
        excludeTimetableId: req.timetable._id,
      })
    );
    const { view, entityId } = req.query;
    
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=timetable-${req.timetable._id}.pdf`);
    
    await generatePdf(req.timetable, schedulerInput, res, { view, entityId });
  } catch (error) {
    return next(error);
  }
});

router.get('/timetable/:id/analytics', protect, authorize('ADMIN'), loadTimetable, async (req, res, next) => {
  try {
    const schedulerInput = await buildSchedulerInput(req.timetable.academicContext, {
      configurationSnapshot: req.timetable.configurationSnapshot,
      excludeTimetableId: req.timetable._id,
    });
    const analytics = computeAnalytics(req.timetable, schedulerInput);
    res.json(analytics);
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
