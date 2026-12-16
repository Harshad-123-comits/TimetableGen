const mongoose = require('mongoose');

const TimetableEntrySchema = new mongoose.Schema({
  sessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'TeachingSession', required: true },
  subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject' },
  facultyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Faculty', required: true },
  resourceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Resource', required: true },
  divisionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Division', required: true },
  batchIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Batch' }], // If practical/lab
  day: { type: String, required: true },
  startPeriodId: { type: String, required: true },
  periodIds: [{ type: String, required: true }], // All occupied periods for this session
  locked: { type: Boolean, default: false }
}, { _id: false });

const TimetableSchema = new mongoose.Schema({
  status: { 
    type: String, 
    enum: [
      'GENERATED', 'OPTIMAL', 'FEASIBLE', 'INFEASIBLE', 'UNKNOWN', 'ERROR', 
      'DRAFT', 'VALIDATED', 'APPROVAL_REQUESTED', 'APPROVED', 'REJECTED', 'PUBLISHED', 'ARCHIVED', 'EXTERNAL_FIXED'
    ], 
    required: true 
  },
  isFixed: { type: Boolean, default: false },
  sourceLabel: { type: String, trim: true },
  version: { type: Number, default: 1 },
  sourceTimetableId: { type: mongoose.Schema.Types.ObjectId, ref: 'Timetable' },
  sourceVersion: { type: Number },
  impactChainDepth: { type: Number, default: 0 },
  impactReportId: { type: mongoose.Schema.Types.ObjectId, ref: 'ImpactReport' },
  
  publishedAt: { type: Date },
  publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  approvedAt: { type: Date },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  validatedAt: { type: Date },
  validatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  approvalRequestedAt: { type: Date },
  approvalRequestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  rejectedAt: { type: Date },
  rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  rejectionReason: { type: String },

  
  academicContext: {
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicYear' },
    semesterId: { type: mongoose.Schema.Types.ObjectId, ref: 'Semester' },
    departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department' },
    divisionIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Division' }]
  },
  
  entries: [TimetableEntrySchema],
  
  qualityScore: { type: Number },
  solverStatistics: { type: mongoose.Schema.Types.Mixed },
  diagnostics: [{ type: mongoose.Schema.Types.Mixed }], // For infeasible tables
  
  generationMetadata: {
    solverVersion: { type: String, default: 'OR-Tools CP-SAT 9.10' },
    configurationVersion: { type: mongoose.Schema.Types.ObjectId, ref: 'CollegeConfig' },
    generationTimestamp: { type: Date, default: Date.now }
  },

  configurationSnapshot: { type: mongoose.Schema.Types.Mixed },
  constraintSnapshot: [{ type: mongoose.Schema.Types.Mixed }],

  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

TimetableSchema.index({ status: 1, 'academicContext.departmentId': 1 });
TimetableSchema.index({ status: 1, isFixed: 1, 'academicContext.semesterId': 1 });
TimetableSchema.index({ 'academicContext.semesterId': 1, 'academicContext.departmentId': 1, status: 1 });
TimetableSchema.index({ 'academicContext.divisionIds': 1, status: 1 });
TimetableSchema.index({ createdBy: 1, createdAt: -1 });
module.exports = mongoose.model('Timetable', TimetableSchema);
