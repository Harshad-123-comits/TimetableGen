const mongoose = require('mongoose');

const MovedSessionSchema = new mongoose.Schema(
  {
    sessionId: { type: String, required: true },
    subjectName: { type: String },
    reason: { type: String },
    before: { type: String },
    after: { type: String },
  },
  { _id: false }
);

const AffectedTimetableSchema = new mongoose.Schema(
  {
    timetableId: { type: mongoose.Schema.Types.ObjectId, ref: 'Timetable', required: true },
    departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department' },
    departmentName: { type: String },
    sourceVersion: { type: Number },
    hodApproved: { type: Boolean, default: false },
    hodApprovedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    hodApprovedAt: { type: Date },
    rejected: { type: Boolean, default: false },
    rejectionReason: { type: String },
    proposedEntries: [{ type: mongoose.Schema.Types.Mixed }],
    movedSessions: [MovedSessionSchema],
    createdDraftTimetableId: { type: mongoose.Schema.Types.ObjectId, ref: 'Timetable' },
  },
  { _id: false }
);

const ImpactReportSchema = new mongoose.Schema(
  {
    sourceTimetableId: { type: mongoose.Schema.Types.ObjectId, ref: 'Timetable' },
    academicContext: {
      semesterId: { type: mongoose.Schema.Types.ObjectId, ref: 'Semester' },
      departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department' },
      divisionIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Division' }],
    },
    status: {
      type: String,
      enum: ['PENDING_HOD_APPROVALS', 'READY_TO_APPLY', 'APPLIED', 'REJECTED', 'NO_IMPACT'],
      default: 'PENDING_HOD_APPROVALS',
    },
    reason: { type: String },
    cascadeDepth: { type: Number, default: 1 },
    affectedTimetables: [AffectedTimetableSchema],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    appliedAt: { type: Date },
    appliedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

ImpactReportSchema.index({ status: 1, createdAt: -1 });
ImpactReportSchema.index({ 'affectedTimetables.departmentId': 1 });

module.exports = mongoose.model('ImpactReport', ImpactReportSchema);
