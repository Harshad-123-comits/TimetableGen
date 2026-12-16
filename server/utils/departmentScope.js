const mongoose = require('mongoose');
const { Department } = require('../models/AcademicHierarchy');

/**
 * Resolves a user's `department` string (code, name, or ObjectId string)
 * to an array of matching active Department ObjectIds.
 */
async function resolveUserDepartmentIds(departmentValue) {
  if (!departmentValue || typeof departmentValue !== 'string') return [];
  const trimmed = departmentValue.trim();
  if (!trimmed) return [];

  const orConditions = [
    { code: new RegExp(`^${trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
    { name: new RegExp(`^${trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
  ];
  if (mongoose.Types.ObjectId.isValid(trimmed)) {
    orConditions.push({ _id: trimmed });
  }

  const depts = await Department.find({ isActive: true, $or: orConditions }).select('_id').lean();
  return depts.map((d) => d._id);
}

module.exports = { resolveUserDepartmentIds };
