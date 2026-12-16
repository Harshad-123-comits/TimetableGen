const mongoose = require('mongoose');

const ExamSlotSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
  },
  { _id: false }
);

const ExamRuleSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    type: { type: String, enum: ['HARD', 'SOFT'], default: 'SOFT' },
    weight: { type: Number, default: 5 },
    params: { type: mongoose.Schema.Types.Mixed, default: {} },
    humanSummary: { type: String },
    supportedBySolver: { type: Boolean, default: true },
  },
  { _id: false }
);

const ExamConfigSchema = new mongoose.Schema(
  {
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicYear', required: true },
    semesterId: { type: mongoose.Schema.Types.ObjectId, ref: 'Semester', required: true },
    departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
    years: [{ type: String, trim: true }],
    startDate: { type: String, required: true },
    endDate: { type: String, required: true },
    excludedDates: [{ type: String, trim: true }],
    slots: { type: [ExamSlotSchema], default: [] },
    roomIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Resource' }],
    invigilatorPoolIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Faculty' }],
    maxDutiesPerFaculty: { type: Number, default: 4 },
    minGapDaysBetweenExams: { type: Number, default: 0 },
    rules: { type: [ExamRuleSchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

ExamConfigSchema.index({ academicYearId: 1, semesterId: 1, departmentId: 1 });

module.exports = mongoose.model('ExamConfig', ExamConfigSchema);
