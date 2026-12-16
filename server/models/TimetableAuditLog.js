const mongoose = require('mongoose');

const TimetableAuditLogSchema = new mongoose.Schema({
  entityType: { type: String, enum: ['WEEKLY', 'EXAM'], default: 'WEEKLY' },
  timetableId: { type: mongoose.Schema.Types.ObjectId, ref: 'Timetable', required: true },
  version: { type: Number, required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, // Can be null if system generated
  action: { 
    type: String, 
    enum: [
      'GENERATED', 
      'CREATE_DRAFT', 
      'MOVE_SESSION', 
      'VALIDATED', 
      'REQUEST_APPROVAL', 
      'APPROVED', 
      'REJECTED', 
      'PUBLISHED', 
      'ARCHIVED',
      'IMPORT_TIMETABLE',
      'LOCK_SESSION',
      'UNLOCK_SESSION',
      'RESOLVE_UNLOCKED',
      'AI_EDIT_APPLIED',
      'ROLLBACK',
      'IMPACT_DRAFT_CREATED'
    ], 
    required: true 
  },
  oldStatus: { type: String },
  newStatus: { type: String },
  sessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Session' },
  details: { type: mongoose.Schema.Types.Mixed }, // Arbitrary details like oldDay, oldPeriodIds, rejection reason
  timestamp: { type: Date, default: Date.now, required: true }
});

TimetableAuditLogSchema.index({ timetableId: 1, timestamp: -1 });

module.exports = mongoose.model('TimetableAuditLog', TimetableAuditLogSchema);
