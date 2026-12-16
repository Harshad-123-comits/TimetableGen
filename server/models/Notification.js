const mongoose = require('mongoose');

const NotificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    type: {
      type: String,
      enum: [
        'APPROVAL_REQUESTED',
        'TIMETABLE_APPROVED',
        'TIMETABLE_REJECTED',
        'TIMETABLE_PUBLISHED',
        'IMPACT_CHANGE_REQUESTED',
        'GENERAL',
      ],
      default: 'GENERAL',
    },
    title: { type: String, required: true },
    message: { type: String, required: true },
    link: { type: String },
    metadata: { type: mongoose.Schema.Types.Mixed },
    read: { type: Boolean, default: false },
    readAt: { type: Date },
  },
  { timestamps: true }
);

NotificationSchema.index({ userId: 1, read: 1, createdAt: -1 });

module.exports = mongoose.model('Notification', NotificationSchema);
