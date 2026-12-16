const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/authMiddleware');
const { Department, Division, Semester } = require('../models/AcademicHierarchy');
const { Faculty } = require('../models/Faculty');
const { Subject } = require('../models/Subject');
const Resource = require('../models/Resource');
const Constraint = require('../models/Constraint');
const Timetable = require('../models/Timetable');

router.get('/summary', protect, async (req, res, next) => {
  try {
    const isFaculty = req.user && req.user.role === 'FACULTY';

    const timetableFilter = isFaculty
      ? {
          status: 'PUBLISHED',
          ...(req.user.facultyId ? { 'entries.facultyId': req.user.facultyId } : { _id: null }),
        }
      : {};

    const [
      departments,
      semesters,
      divisions,
      faculty,
      subjects,
      resources,
      constraints,
      totalTimetables,
      publishedTimetables,
      latestTimetables,
    ] = await Promise.all([
      Department.countDocuments({ isActive: true }),
      Semester.countDocuments({ isActive: true }),
      Division.countDocuments({ isActive: true }),
      Faculty.countDocuments({ isActive: true }),
      Subject.countDocuments({ isActive: true }),
      Resource.countDocuments({ isActive: true }),
      isFaculty ? Promise.resolve(0) : Constraint.countDocuments({ status: 'ACTIVE' }),
      Timetable.countDocuments(timetableFilter),
      Timetable.countDocuments({ ...timetableFilter, status: 'PUBLISHED' }),
      Timetable.find(timetableFilter)
        .sort({ updatedAt: -1 })
        .limit(5)
        .select('status version academicContext qualityScore createdAt updatedAt')
        .populate('academicContext.semesterId', 'name')
        .populate('academicContext.departmentId', 'name code')
        .populate('academicContext.divisionIds', 'name')
        .lean(),
    ]);

    return res.json({
      counts: {
        departments,
        semesters,
        divisions,
        faculty,
        subjects,
        resources,
        constraints,
        timetables: totalTimetables,
        publishedTimetables,
      },
      latestTimetables,
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
