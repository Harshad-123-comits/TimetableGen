const mongoose = require('mongoose');

const SubjectSchema = new mongoose.Schema({
  name: { type: String, required: true },
  code: { type: String, required: true },
  departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
  semesterId: { type: mongoose.Schema.Types.ObjectId, ref: 'Semester', required: true },
  divisionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Division', required: true },
  year: { type: String, trim: true }, // e.g., '1st Year', '3rd Year'
  
  // Optional, if this subject is specifically for one batch (e.g., Lab Batch A1)
  batchId: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch' },
  
  type: { 
    type: String, 
    enum: ['THEORY', 'PRACTICAL', 'TUTORIAL', 'SEMINAR', 'PROJECT', 'ACTIVITY'], 
    required: true 
  },

  // Elective & shared/cross-department options
  isElective: { type: Boolean, default: false },
  electiveGroup: { type: String, trim: true },
  isShared: { type: Boolean, default: false },
  sharedDivisionIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Division' }],
  allowCrossDepartmentFaculty: { type: Boolean, default: false },
  allowCrossDepartmentResources: { type: Boolean, default: false },
  
  // Workload configuration
  requiredPeriodsPerWeek: { type: Number, required: true }, // e.g., 4 periods total
  periodsPerSession: { type: Number, required: true, default: 1 }, // e.g., 2 periods per lab session
  minSessionsPerWeek: { type: Number },
  maxSessionsPerDay: { type: Number, default: 1 },
  
  // Resource requirements (Phase 6)
  requiredResourceTypeId: { type: mongoose.Schema.Types.ObjectId, ref: 'ResourceType' },
  minimumCapacity: { type: Number, default: 60 },
  requiredEquipmentIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Equipment' }],
  laboratoryMandatory: { type: Boolean, default: false },
  preferredResourceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Resource' },
  minimumWorkstations: { type: Number },
  requiredSimultaneousBatches: { type: Number, default: 1 },
  
  // Preferences
  preferredDays: [{ type: String }],
  preferredPeriods: [{ type: String }],
  
  // Assignment
  eligibleFacultyIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Faculty' }],
  
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

// The fundamental scheduling unit generated from Subjects
const TeachingSessionSchema = new mongoose.Schema({
  subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true },
  divisionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Division', required: true },
  batchId: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch' },
  
  sessionIndex: { type: Number, required: true }, // e.g. Session 1, Session 2
  
  type: { type: String, required: true }, // Inherited from Subject
  durationPeriods: { type: Number, required: true }, // Inherited from periodsPerSession
  
  requiredResourceTypeId: { type: mongoose.Schema.Types.ObjectId, ref: 'ResourceType' },
  minimumCapacity: { type: Number },
  requiredEquipmentIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Equipment' }],
  laboratoryMandatory: { type: Boolean, default: false },
  preferredResourceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Resource' },
  minimumWorkstations: { type: Number },
  requiredSimultaneousBatches: { type: Number, default: 1 },
  isElective: { type: Boolean, default: false },
  electiveGroup: { type: String, trim: true },
  isShared: { type: Boolean, default: false },
  sharedDivisionIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Division' }],
  allowCrossDepartmentFaculty: { type: Boolean, default: false },
  allowCrossDepartmentResources: { type: Boolean, default: false },
  
  eligibleFacultyIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Faculty' }]
}, { timestamps: true });

SubjectSchema.index({ isActive: 1, departmentId: 1, semesterId: 1 });
TeachingSessionSchema.index({ divisionId: 1 });
TeachingSessionSchema.index({ subjectId: 1 });
module.exports = {
  Subject: mongoose.model('Subject', SubjectSchema),
  TeachingSession: mongoose.model('TeachingSession', TeachingSessionSchema)
};
