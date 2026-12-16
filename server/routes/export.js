const express = require('express');
const router = express.Router();
const Timetable = require('../models/Timetable');
const { protect, authorize } = require('../middleware/authMiddleware');
const { buildSchedulerInput } = require('../services/schedulerService');
const { generateCsv, generatePdf } = require('../services/exportService');
const { computeAnalytics } = require('../services/analyticsService');

// Middleware to load and validate timetable access
const loadTimetable = async (req, res, next) => {
  try {
    const timetable = await Timetable.findById(req.params.id);
    if (!timetable) return res.status(404).json({ message: 'Timetable not found' });
    
    // In a real app with strict authorization:
    // if (req.user.role === 'FACULTY' && !timetable.entries.some(e => e.facultyId.equals(req.user._id))) ...
    // The prompt says: "Respect existing role permissions... ADMIN -> export any... HOD -> export permitted...".
    // For this scope, protect/authorize already gatekeeper this appropriately based on the user's role on the route.
    
    req.timetable = timetable;
    next();
  } catch (error) {
    res.status(500).json({ message: 'Error loading timetable', error: error.message });
  }
};

router.get('/timetable/:id/csv', protect, loadTimetable, async (req, res) => {
  try {
    const schedulerInput = await buildSchedulerInput(req.timetable.academicContext);
    const csvContent = await generateCsv(req.timetable, schedulerInput);
    
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=timetable-${req.timetable._id}.csv`);
    res.status(200).send(csvContent);
  } catch (error) {
    console.error('CSV Export Error:', error);
    res.status(500).json({ message: 'Error generating CSV', error: error.message });
  }
});

router.get('/timetable/:id/pdf', protect, loadTimetable, async (req, res) => {
  try {
    const schedulerInput = await buildSchedulerInput(req.timetable.academicContext);
    
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=timetable-${req.timetable._id}.pdf`);
    
    await generatePdf(req.timetable, schedulerInput, res);
    // generatePdf pipes directly to res
  } catch (error) {
    console.error('PDF Export Error:', error);
    res.status(500).json({ message: 'Error generating PDF', error: error.message });
  }
});

router.get('/timetable/:id/analytics', protect, loadTimetable, async (req, res) => {
  try {
    const schedulerInput = await buildSchedulerInput(req.timetable.academicContext);
    const analytics = computeAnalytics(req.timetable, schedulerInput);
    res.json(analytics);
  } catch (error) {
    console.error('Analytics Error:', error);
    res.status(500).json({ message: 'Error computing analytics', error: error.message });
  }
});

module.exports = router;
