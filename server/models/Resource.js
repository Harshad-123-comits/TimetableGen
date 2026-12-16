const mongoose = require('mongoose');

const ResourceAvailabilitySchema = new mongoose.Schema({
  day: { type: String, required: true },
  periodIds: [{ type: mongoose.Schema.Types.ObjectId }]
}, { _id: false });

const ResourceSchema = new mongoose.Schema({
  name: { type: String, required: true },
  code: { type: String, required: true, unique: true },
  resourceTypeId: { type: mongoose.Schema.Types.ObjectId, ref: 'ResourceType', required: true },
  resourceCategory: { 
    type: String, 
    enum: ['ROOM', 'LAB', 'OTHER'], 
    required: true 
  },
  capacity: { type: Number, required: true },
  examSeatingCapacity: { type: Number },
  departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department' },
  availability: [ResourceAvailabilitySchema],
  equipmentIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Equipment' }],
  
  // Laboratory specific (but part of unified model)
  workstations: { type: Number },
  maxSimultaneousBatches: { type: Number, default: 1 },
  specialRequirements: [{ type: String }],
  
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

ResourceSchema.index({ isActive: 1, departmentId: 1, resourceTypeId: 1 });
module.exports = mongoose.model('Resource', ResourceSchema);
