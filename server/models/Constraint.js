const mongoose = require('mongoose');

const ConstraintSchema = new mongoose.Schema({
  code: { type: String, required: true },
  name: { type: String, required: true },
  description: { type: String },
  enabled: { type: Boolean, default: true },
  type: { type: String, enum: ['HARD', 'SOFT'], required: true },
  priority: { type: Number },
  weight: { type: Number },
  scope: { 
    type: String, 
    enum: ['COLLEGE', 'ACADEMIC_YEAR', 'SEMESTER', 'DEPARTMENT', 'DIVISION', 'BATCH', 'FACULTY', 'SUBJECT', 'SESSION', 'RESOURCE', 'RESOURCE_TYPE'], 
    required: true 
  },
  target: { type: mongoose.Schema.Types.Mixed }, // Store the specific ID object, e.g. { facultyId: '...' }
  parameters: { type: mongoose.Schema.Types.Mixed }, // Structured parameters
  source: { type: String, enum: ['MANUAL', 'GEMINI', 'SYSTEM'], default: 'MANUAL' },
  naturalLanguageInput: { type: String }, // For audit if source is GEMINI
  status: { type: String, enum: ['PENDING_REVIEW', 'ACTIVE', 'ARCHIVED'], default: 'ACTIVE' }, // Lifecycle
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

ConstraintSchema.index({ code: 1, scope: 1 });
module.exports = mongoose.model('Constraint', ConstraintSchema);
