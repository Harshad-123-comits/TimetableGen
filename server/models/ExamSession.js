const mongoose = require('mongoose');

const ExamSessionSchema = new mongoose.Schema(
  {
    examConfigId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamConfig', required: true },
    subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true },
    departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
    semesterId: { type: mongoose.Schema.Types.ObjectId, ref: 'Semester', required: true },
    year: { type: String, trim: true, default: 'General' },
    groupKey: { type: String, trim: true, default: 'ALL' },
    studentCount: { type: Number, required: true, min: 1, default: 60 },
    durationMinutes: { type: Number, default: 180 },
    invigilatorsPerRoom: { type: Number, default: 1, min: 1 },
    teachingFacultyIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Faculty' }],
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

ExamSessionSchema.index({ examConfigId: 1, year: 1 });

module.exports = mongoose.model('ExamSession', ExamSessionSchema);
