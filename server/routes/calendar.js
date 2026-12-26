const express = require('express');
const router = express.Router();
const SemesterCalendar = require('../models/SemesterCalendar');
const CollegeConfig = require('../models/CollegeConfig');
const { AcademicYear, Semester } = require('../models/AcademicHierarchy');
const { protect, authorize } = require('../middleware/authMiddleware');
const { validateObjectId, validateObjectIdQuery } = require('../middleware/validateObjectId');
const { validate } = require('../middleware/validateMiddleware');
const { AppError } = require('../middleware/errorMiddleware');
const {
  validateAndNormalizeCalendarInput,
  computeCalendarSummary,
  parseHolidaysCsv,
} = require('../services/calendarService');
const { calendarCreateSchema, calendarUpdateSchema } = require('../utils/schemas');

router.param('id', validateObjectId('id'));

async function attachSummary(doc, config) {
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  const summary = await computeCalendarSummary(plain, config);
  return { ...plain, summary };
}

router.get(
  '/',
  protect,
  validateObjectIdQuery('academicYearId', 'semesterId', 'departmentId'),
  async (req, res, next) => {
    try {
      const filter = { isActive: true };
      if (req.query.academicYearId) filter.academicYearId = req.query.academicYearId;
      if (req.query.semesterId) filter.semesterId = req.query.semesterId;
      if (req.query.departmentId) filter.departmentId = req.query.departmentId;

      const [calendars, config] = await Promise.all([
        SemesterCalendar.find(filter)
          .populate('academicYearId', 'name')
          .populate('semesterId', 'name')
          .populate('departmentId', 'name code')
          .sort({ startDate: -1 })
          .lean(),
        CollegeConfig.findOne({ isActive: true }).lean(),
      ]);

      const enriched = await Promise.all(calendars.map((c) => attachSummary(c, config)));
      return res.json(enriched);
    } catch (err) {
      return next(err);
    }
  }
);

router.post('/parse-holidays-csv', protect, authorize('ADMIN'), async (req, res, next) => {
  try {
    const holidays = parseHolidaysCsv(req.body?.csvText || '');
    return res.json({ holidays });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', protect, async (req, res, next) => {
  try {
    const [calendar, config] = await Promise.all([
      SemesterCalendar.findById(req.params.id)
        .populate('academicYearId', 'name')
        .populate('semesterId', 'name')
        .populate('departmentId', 'name code')
        .lean(),
      CollegeConfig.findOne({ isActive: true }).lean(),
    ]);
    if (!calendar) {
      return next(new AppError('Semester calendar not found', 404, 'CALENDAR_NOT_FOUND'));
    }
    return res.json(await attachSummary(calendar, config));
  } catch (err) {
    return next(err);
  }
});

router.post('/', protect, authorize('ADMIN'), validate(calendarCreateSchema), async (req, res, next) => {
  try {
    const [yearDoc, semDoc, config] = await Promise.all([
      AcademicYear.findById(req.body.academicYearId).lean(),
      Semester.findById(req.body.semesterId).lean(),
      CollegeConfig.findOne({ isActive: true }).lean(),
    ]);
    if (!yearDoc) return next(new AppError('Academic year not found', 404, 'ACADEMIC_YEAR_NOT_FOUND'));
    if (!semDoc) return next(new AppError('Semester not found', 404, 'SEMESTER_NOT_FOUND'));

    const normalized = validateAndNormalizeCalendarInput(req.body);
    const created = await SemesterCalendar.create({
      ...normalized,
      academicYearId: req.body.academicYearId,
      semesterId: req.body.semesterId,
      departmentId: req.body.departmentId || null,
      calendarVersion: 1,
    });

    const populated = await SemesterCalendar.findById(created._id)
      .populate('academicYearId', 'name')
      .populate('semesterId', 'name')
      .populate('departmentId', 'name code')
      .lean();

    return res.status(201).json(await attachSummary(populated, config));
  } catch (err) {
    return next(err);
  }
});

router.put('/:id', protect, authorize('ADMIN'), validate(calendarUpdateSchema), async (req, res, next) => {
  try {
    const existing = await SemesterCalendar.findById(req.params.id).lean();
    if (!existing) {
      return next(new AppError('Semester calendar not found', 404, 'CALENDAR_NOT_FOUND'));
    }

    const normalized = validateAndNormalizeCalendarInput(req.body, existing);
    const config = await CollegeConfig.findOne({ isActive: true }).lean();

    const updated = await SemesterCalendar.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          name: normalized.name,
          startDate: normalized.startDate,
          endDate: normalized.endDate,
          workingWeekdays: normalized.workingWeekdays,
          holidays: normalized.holidays,
          vacations: normalized.vacations,
          noTeachingRanges: normalized.noTeachingRanges,
          dayOverrides: normalized.dayOverrides,
          ...(req.body.departmentId !== undefined ? { departmentId: req.body.departmentId || null } : {}),
        },
        $inc: { calendarVersion: 1 },
      },
      { returnDocument: 'after' }
    )
      .populate('academicYearId', 'name')
      .populate('semesterId', 'name')
      .populate('departmentId', 'name code')
      .lean();

    return res.json(await attachSummary(updated, config));
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', protect, authorize('ADMIN'), async (req, res, next) => {
  try {
    const deleted = await SemesterCalendar.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return next(new AppError('Semester calendar not found', 404, 'CALENDAR_NOT_FOUND'));
    }
    return res.json({ message: 'Semester calendar deleted successfully' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
