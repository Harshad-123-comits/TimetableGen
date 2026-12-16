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

async function canUserApproveDepartment(user, targetDepartmentId) {
  if (!user) return false;
  if (user.role === 'ADMIN') return true;
  if (user.role !== 'HOD') return false;
  if (!targetDepartmentId) return false;
  const allowedIds = await resolveUserDepartmentIds(user.department);
  if (allowedIds.length === 0) return false;
  return allowedIds.some((id) => String(id) === String(targetDepartmentId));
}

module.exports = { resolveUserDepartmentIds, canUserApproveDepartment };
