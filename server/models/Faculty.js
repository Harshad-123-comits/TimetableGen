const mongoose = require('mongoose');

const FacultySchema = new mongoose.Schema({
  name: { type: String, required: true },
  employeeId: { type: String, required: true, unique: true },
  departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
  designation: { type: String },
  
  // Workload Limits
  maxHoursPerDay: { type: Number, default: 6 },
  maxHoursPerWeek: { type: Number, default: 24 },
  maxConsecutivePeriods: { type: Number, default: 3 },
  
  // Break Requirements
  requiresBreak: { type: Boolean, default: true },
  minBreaksPerDay: { type: Number, default: 1 },
  minBreakDurationMinutes: { type: Number, default: 30 },
  
  // Preferences (stored as Period names, e.g., 'P1', 'P3')
  preferredBreakPeriods: [{ type: String }],
  mandatoryBreakPeriods: [{ type: String }],
  preferredTeachingPeriods: [{ type: String }],
  
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

// Weekly Availability Grid
// Represents which periods on which days a faculty is available to teach
const FacultyAvailabilitySchema = new mongoose.Schema({
  facultyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Faculty', required: true, unique: true },
  
  // Array of day objects containing period availability
  // e.g. { day: 'Monday', availablePeriods: ['P1', 'P2', 'P3'] }
  schedule: [{
    day: { type: String, required: true },
    availablePeriods: [{ type: String }]
  }]
}, { timestamps: true });

// Leave Management
const FacultyLeaveSchema = new mongoose.Schema({
  facultyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Faculty', required: true },
  date: { type: Date, required: true },
  
  // TYPE: 'FULL_DAY' or 'PARTIAL'
  type: { type: String, enum: ['FULL_DAY', 'PARTIAL'], required: true },
  
  // Only required if type === 'PARTIAL'
  fromPeriod: { type: String },
  toPeriod: { type: String },
  
  status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], default: 'APPROVED' },
  reason: { type: String }
}, { timestamps: true });

FacultySchema.index({ isActive: 1, departmentId: 1 });
FacultyLeaveSchema.index({ facultyId: 1, status: 1 });
module.exports = {
  Faculty: mongoose.model('Faculty', FacultySchema),
  FacultyAvailability: mongoose.model('FacultyAvailability', FacultyAvailabilitySchema),
  FacultyLeave: mongoose.model('FacultyLeave', FacultyLeaveSchema)
};
