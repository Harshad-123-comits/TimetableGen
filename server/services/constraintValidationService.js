const { getConstraintDefinition } = require('./constraintRegistry');
const FacultyModule = require('../models/Faculty');
const Faculty = FacultyModule.Faculty || FacultyModule;
const { Department } = require('../models/AcademicHierarchy');
// Additional models would be required depending on scope

class ConstraintValidationService {
  /**
   * Validate parameters against registry definition
   */
  async validate(constraintData) {
    const definition = getConstraintDefinition(constraintData.code);
    if (!definition) {
      throw new Error(`Unknown constraint code: ${constraintData.code}`);
    }

    if (!definition.allowedScopes.includes(constraintData.scope)) {
      throw new Error(`Scope ${constraintData.scope} is not allowed for constraint ${constraintData.code}`);
    }

    if (!definition.allowedTypes.includes(constraintData.type)) {
      throw new Error(`Type ${constraintData.type} is not allowed for constraint ${constraintData.code}`);
    }

    // Validate parameters
    const params = constraintData.parameters || {};
    const defParams = definition.parameters || {};
    
    for (const [key, schema] of Object.entries(defParams)) {
      if (schema.required && params[key] === undefined) {
        throw new Error(`Parameter ${key} is required for constraint ${constraintData.code}`);
      }

      const val = params[key];
      if (val !== undefined) {
        if (schema.type === 'integer' && !Number.isInteger(val)) {
          throw new Error(`Parameter ${key} must be an integer`);
        }
        if (schema.minimum !== undefined && val < schema.minimum) {
          throw new Error(`Parameter ${key} must be at least ${schema.minimum}`);
        }
        if (schema.type === 'string' && typeof val !== 'string') {
          throw new Error(`Parameter ${key} must be a string`);
        }
      }
    }

    // Check target existence
    await this.validateTarget(constraintData.scope, constraintData.target);
    
    return true;
  }

  async validateTarget(scope, target) {
    if (!target) {
      if (scope === 'COLLEGE') return; // Target might not be needed for college-wide
      throw new Error('Target is missing');
    }

    if (scope === 'FACULTY' && target.facultyId) {
      const exists = await Faculty.findById(target.facultyId);
      if (!exists) throw new Error(`Faculty target not found: ${target.facultyId}`);
    }
    // Implement other scope checks as needed (DEPARTMENT, DIVISION, etc.)
  }
}

module.exports = new ConstraintValidationService();
