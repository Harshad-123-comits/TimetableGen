const mongoose = require('mongoose');

const WEEKDAYS_ENUM = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const HolidaySchema = new mongoose.Schema(
  {
    date: { type: String, required: true }, // YYYY-MM-DD in COLLEGE_TIMEZONE
    name: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const VacationRangeSchema = new mongoose.Schema(
  {
    from: { type: String, required: true }, // YYYY-MM-DD
    to: { type: String, required: true }, // YYYY-MM-DD
    name: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const NoTeachingRangeSchema = new mongoose.Schema(
  {
    from: { type: String, required: true }, // YYYY-MM-DD
    to: { type: String, required: true }, // YYYY-MM-DD
    reason: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const DayOverrideSchema = new mongoose.Schema(
  {
    date: { type: String, required: true }, // YYYY-MM-DD
    followsWeekday: { type: String, enum: WEEKDAYS_ENUM, required: true },
  },
  { _id: false }
);

const SemesterCalendarSchema = new mongoose.Schema(
  {
    academicYearId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AcademicYear',
      required: true,
    },
    semesterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Semester',
      required: true,
    },
    departmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      default: null,
    },
    name: { type: String, trim: true, default: '' },
    startDate: { type: String, required: true },
    endDate: { type: String, required: true },
    workingWeekdays: {
      type: [{ type: String, enum: WEEKDAYS_ENUM }],
      default: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    },
    holidays: { type: [HolidaySchema], default: [] },
    vacations: { type: [VacationRangeSchema], default: [] },
    noTeachingRanges: { type: [NoTeachingRangeSchema], default: [] },
    dayOverrides: { type: [DayOverrideSchema], default: [] },
    calendarVersion: { type: Number, default: 1 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

SemesterCalendarSchema.index(
  { academicYearId: 1, semesterId: 1, departmentId: 1 },
  { unique: true }
);

module.exports = mongoose.model('SemesterCalendar', SemesterCalendarSchema);
module.exports.WEEKDAYS_ENUM = WEEKDAYS_ENUM;
