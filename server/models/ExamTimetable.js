const mongoose = require('mongoose');

const RoomAllocationSchema = new mongoose.Schema(
  {
    resourceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Resource', required: true },
    roomName: { type: String },
    allocatedStudents: { type: Number, default: 0 },
    invigilatorIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Faculty' }],
  },
  { _id: false }
);

const ExamEntrySchema = new mongoose.Schema(
  {
    examSessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamSession', required: true },
    subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true },
    subjectName: { type: String },
    subjectCode: { type: String },
    year: { type: String, default: 'General' },
    groupKey: { type: String, default: 'ALL' },
    studentCount: { type: Number, default: 60 },
    date: { type: String, required: true },
    slotId: { type: String, required: true },
    slotName: { type: String },
    startTime: { type: String },
    endTime: { type: String },
    roomAllocations: { type: [RoomAllocationSchema], default: [] },
    locked: { type: Boolean, default: false },
  },
  { _id: false }
);

const ExamTimetableSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: [
        'GENERATED',
        'OPTIMAL',
        'FEASIBLE',
        'INFEASIBLE',
        'ERROR',
        'DRAFT',
        'APPROVAL_REQUESTED',
        'APPROVED',
        'REJECTED',
        'PUBLISHED',
        'ARCHIVED',
      ],
      required: true,
      default: 'DRAFT',
    },
    version: { type: Number, default: 1 },
    examConfigId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamConfig', required: true },
    academicContext: {
      academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicYear' },
      semesterId: { type: mongoose.Schema.Types.ObjectId, ref: 'Semester' },
      departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department' },
      years: [{ type: String }],
    },
    entries: { type: [ExamEntrySchema], default: [] },
    diagnostics: [{ type: mongoose.Schema.Types.Mixed }],
    solverStatistics: { type: mongoose.Schema.Types.Mixed },
    qualityScore: { type: Number },
    approvalRequestedAt: { type: Date },
    approvalRequestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    approvedAt: { type: Date },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    rejectedAt: { type: Date },
    rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    rejectionReason: { type: String },
    publishedAt: { type: Date },
    publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

ExamTimetableSchema.index({ 'academicContext.departmentId': 1, status: 1 });
ExamTimetableSchema.index({ examConfigId: 1, version: -1 });

module.exports = mongoose.model('ExamTimetable', ExamTimetableSchema);
