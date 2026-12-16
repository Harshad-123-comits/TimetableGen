const mongoose = require('mongoose');

const WizardSessionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    type: {
      type: String,
      enum: ['WEEKLY', 'UPDATE', 'EXAM'],
      required: true,
    },
    currentStep: {
      type: Number,
      default: 1,
      min: 1,
    },
    context: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    stepData: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    status: {
      type: String,
      enum: ['IN_PROGRESS', 'COMPLETED', 'ABANDONED'],
      default: 'IN_PROGRESS',
    },
  },
  { timestamps: true }
);

WizardSessionSchema.index({ userId: 1, type: 1 }, { unique: true });

module.exports = mongoose.model('WizardSession', WizardSessionSchema);
