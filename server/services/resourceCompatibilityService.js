const mongoose = require('mongoose');
const Resource = require('../models/Resource');

/**
 * Service to evaluate if a TeachingSession is compatible with a given Resource
 * and to find all eligible resources for a session.
 */
class ResourceCompatibilityService {
  /**
   * Check if a specific resource is compatible with session requirements
   * 
   * @param {Object} resource - The populated resource object
   * @param {Object} requirements - The session requirements
   * @returns {Object} { compatible: boolean, resourceId: string, reasons: string[] }
   */
  checkCompatibility(resource, requirements) {
    const reasons = [];

    // 1. Resource active status
    if (!resource.isActive) {
      reasons.push('Resource is inactive');
    }

    // 2. Laboratory mandatory check
    if (requirements.laboratoryMandatory && resource.resourceCategory !== 'LAB') {
      reasons.push(`Session requires a laboratory, but resource is of category ${resource.resourceCategory}`);
    }

    // 3. Resource type check
    if (requirements.requiredResourceTypeId && 
        resource.resourceTypeId.toString() !== requirements.requiredResourceTypeId.toString()) {
      reasons.push('Resource type does not match required type');
    }

    // 4. Capacity check
    if (requirements.minimumCapacity && resource.capacity < requirements.minimumCapacity) {
      reasons.push(`Capacity is ${resource.capacity} but session requires ${requirements.minimumCapacity}`);
    }

    // 5. Workstation requirements
    if (requirements.minimumWorkstations && 
        (!resource.workstations || resource.workstations < requirements.minimumWorkstations)) {
      reasons.push(`Workstations available: ${resource.workstations || 0}, required: ${requirements.minimumWorkstations}`);
    }

    // 6. Batch capacity
    if (requirements.requiredSimultaneousBatches && 
        (!resource.maxSimultaneousBatches || resource.maxSimultaneousBatches < requirements.requiredSimultaneousBatches)) {
      reasons.push(`Max simultaneous batches is ${resource.maxSimultaneousBatches || 1}, required: ${requirements.requiredSimultaneousBatches}`);
    }

    // 7. Preferred resource check
    if (requirements.preferredResourceId && 
        resource._id.toString() !== requirements.preferredResourceId.toString()) {
      // NOTE: This might be a soft constraint (preference), but if we treat it as strict filter:
      // Actually, standard scheduling treats 'preferred' as a bonus, not a strict requirement.
      // If we want to strictly filter by preferred resource:
      // reasons.push('Not the preferred resource');
      // For now, we'll let it be compatible even if not preferred, but it's noted.
    }

    // 8. Required equipment check
    if (requirements.requiredEquipmentIds && requirements.requiredEquipmentIds.length > 0) {
      const resourceEqIds = resource.equipmentIds.map(id => id.toString());
      const missingEq = requirements.requiredEquipmentIds.filter(reqId => !resourceEqIds.includes(reqId.toString()));
      if (missingEq.length > 0) {
        reasons.push(`Missing required equipment IDs: ${missingEq.join(', ')}`);
      }
    }

    return {
      compatible: reasons.length === 0,
      resourceId: resource._id,
      reasons
    };
  }

  /**
   * Check if a resource is available at a specific day and period
   */
  isResourceAvailableAt(resource, day, periodId) {
    if (!resource.availability || resource.availability.length === 0) return false;
    
    const dayAvail = resource.availability.find(a => a.day === day);
    if (!dayAvail) return false;
    
    return dayAvail.periodIds.some(pId => pId.toString() === periodId.toString());
  }

  /**
   * Find all eligible resources for a session
   * 
   * @param {Object} requirements - Session requirements
   * @param {string} [day] - Optional day filter
   * @param {string} [periodId] - Optional period filter
   * @returns {Promise<Array>} List of compatible resources with diagnostics
   */
  async findEligibleResources(requirements, day, periodId) {
    const resources = await Resource.find({}).lean();
    const results = [];
    
    for (const resource of resources) {
      const compatCheck = this.checkCompatibility(resource, requirements);
      
      // If Day and Period are provided, also check availability
      if (compatCheck.compatible && day && periodId) {
        const isAvail = this.isResourceAvailableAt(resource, day, periodId);
        if (!isAvail) {
          compatCheck.compatible = false;
          compatCheck.reasons.push(`Resource is not available on ${day} at period ${periodId}`);
        }
      }
      
      results.push(compatCheck);
    }
    
    return results;
  }
}

module.exports = new ResourceCompatibilityService();
