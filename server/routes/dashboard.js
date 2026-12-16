const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/authMiddleware');
const { Department, Division, Semester } = require('../models/AcademicHierarchy');
const { Faculty } = require('../models/Faculty');
const { Subject } = require('../models/Subject');
const Resource = require('../models/Resource');
const Constraint = require('../models/Constraint');
const Timetable = require('../models/Timetable');
const WizardSession = require('../models/WizardSession');
const { resolveUserDepartmentIds } = require('../utils/departmentScope');

const TIMETABLE_POPULATE = [
  { path: 'academicContext.semesterId', select: 'name' },
  { path: 'academicContext.departmentId', select: 'name code' },
  { path: 'academicContext.divisionIds', select: 'name year' },
];

router.get('/summary', protect, async (req, res, next) => {
  try {
    const role = req.user?.role;
    const isFaculty = role === 'FACULTY';
    const isHod = role === 'HOD';

    const timetableFilter = isFaculty
      ? {
          status: 'PUBLISHED',
          ...(req.user.facultyId ? { 'entries.facultyId': req.user.facultyId } : { _id: null }),
        }
      : {};

    let approvalFilter = { status: 'APPROVAL_REQUESTED' };
    if (isHod && req.user.department) {
      const deptIds = await resolveUserDepartmentIds(req.user.department);
      approvalFilter = {
        status: 'APPROVAL_REQUESTED',
        'academicContext.departmentId': { $in: deptIds },
      };
    }

    const draftStatuses = ['DRAFT', 'OPTIMAL', 'FEASIBLE', 'VALIDATED', 'REJECTED'];
    const myDraftFilter = isFaculty
      ? { _id: null }
      : role === 'ADMIN'
        ? { status: { $in: draftStatuses } }
        : { status: { $in: draftStatuses }, createdBy: req.user._id };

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
      pendingApprovals,
      myDrafts,
      latestPublished,
      activeWizardSessions,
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
        .populate(TIMETABLE_POPULATE)
        .lean(),
      isFaculty
        ? Promise.resolve([])
        : Timetable.find(approvalFilter)
            .sort({ approvalRequestedAt: -1, updatedAt: -1 })
            .limit(10)
            .select('status version academicContext approvalRequestedAt createdBy updatedAt')
            .populate(TIMETABLE_POPULATE)
            .lean(),
      Timetable.find(myDraftFilter)
        .sort({ updatedAt: -1 })
        .limit(5)
        .select('status version academicContext rejectionReason updatedAt')
        .populate(TIMETABLE_POPULATE)
        .lean(),
      Timetable.find({ ...timetableFilter, status: 'PUBLISHED' })
        .sort({ publishedAt: -1, updatedAt: -1 })
        .limit(5)
        .select('status version academicContext publishedAt qualityScore updatedAt')
        .populate(TIMETABLE_POPULATE)
        .lean(),
      isFaculty
        ? Promise.resolve([])
        : WizardSession.find({ userId: req.user._id, status: 'IN_PROGRESS' })
            .sort({ updatedAt: -1 })
            .select('type currentStep updatedAt context')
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
        pendingApprovals: pendingApprovals.length,
        myDrafts: myDrafts.length,
      },
      latestTimetables,
      pendingApprovals,
      myDrafts,
      latestPublished,
      activeWizardSessions,
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
