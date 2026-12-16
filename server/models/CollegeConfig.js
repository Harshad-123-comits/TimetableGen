const mongoose = require('mongoose');

const PeriodSchema = new mongoose.Schema({
  id: { type: String },
  name: { type: String, required: true },
  startTime: { type: String, required: true }, // Format HH:mm
  endTime: { type: String, required: true },
  durationMinutes: { type: Number, required: true },
  type: {
    type: String,
    enum: ['TEACHING', 'BREAK', 'LUNCH', 'ACTIVITY', 'RESERVED'],
    default: 'TEACHING',
  },
  enabled: { type: Boolean, default: true },
});

const BreakSchema = new mongoose.Schema({
  id: { type: String },
  name: { type: String, required: true },
  startTime: { type: String, required: true },
  endTime: { type: String, required: true },
  type: { type: String, default: 'LUNCH' },
});

const DayScheduleSchema = new mongoose.Schema({
  day: { type: String, required: true },
  endTime: { type: String },
  enabledPeriodIds: [{ type: String }],
}, { _id: false });

const CollegeConfigSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    workingDays: [{ type: String }],
    collegeStartTime: { type: String, required: true },
    collegeEndTime: { type: String, required: true },
    periods: [PeriodSchema],
    breaks: [BreakSchema],
    daySchedules: [DayScheduleSchema],
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('CollegeConfig', CollegeConfigSchema);
