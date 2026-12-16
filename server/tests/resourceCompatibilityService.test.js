const mongoose = require('mongoose');
const resourceCompatibilityService = require('../services/resourceCompatibilityService');
const Resource = require('../models/Resource');

describe('Resource Compatibility Service', () => {
  let mockResource;

  beforeEach(() => {
    mockResource = {
      _id: new mongoose.Types.ObjectId(),
      isActive: true,
      resourceCategory: 'LAB',
      resourceTypeId: new mongoose.Types.ObjectId(),
      capacity: 60,
      workstations: 30,
      maxSimultaneousBatches: 2,
      equipmentIds: [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()],
      availability: [
        {
          day: 'Monday',
          periodIds: [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()]
        }
      ]
    };
  });

  test('Compatible resource should pass', () => {
    const requirements = {
      minimumCapacity: 50,
      laboratoryMandatory: true,
      requiredResourceTypeId: mockResource.resourceTypeId
    };

    const result = resourceCompatibilityService.checkCompatibility(mockResource, requirements);
    expect(result.compatible).toBe(true);
    expect(result.reasons.length).toBe(0);
  });

  test('Inactive resource should fail', () => {
    mockResource.isActive = false;
    const result = resourceCompatibilityService.checkCompatibility(mockResource, {});
    expect(result.compatible).toBe(false);
    expect(result.reasons).toContain('Resource is inactive');
  });

  test('Capacity mismatch should fail', () => {
    const requirements = { minimumCapacity: 100 };
    const result = resourceCompatibilityService.checkCompatibility(mockResource, requirements);
    expect(result.compatible).toBe(false);
    expect(result.reasons[0]).toMatch(/Capacity is 60 but session requires 100/);
  });

  test('Equipment mismatch should fail', () => {
    const missingEqId = new mongoose.Types.ObjectId();
    const requirements = { 
      requiredEquipmentIds: [mockResource.equipmentIds[0], missingEqId] 
    };
    
    const result = resourceCompatibilityService.checkCompatibility(mockResource, requirements);
    expect(result.compatible).toBe(false);
    expect(result.reasons[0]).toMatch(/Missing required equipment IDs/);
  });

  test('Workstation mismatch should fail', () => {
    const requirements = { minimumWorkstations: 40 };
    const result = resourceCompatibilityService.checkCompatibility(mockResource, requirements);
    expect(result.compatible).toBe(false);
    expect(result.reasons[0]).toMatch(/Workstations available: 30, required: 40/);
  });

  test('Batch capacity mismatch should fail', () => {
    const requirements = { requiredSimultaneousBatches: 3 };
    const result = resourceCompatibilityService.checkCompatibility(mockResource, requirements);
    expect(result.compatible).toBe(false);
    expect(result.reasons[0]).toMatch(/Max simultaneous batches is 2, required: 3/);
  });

  test('Laboratory mandatory check should fail for non-lab', () => {
    mockResource.resourceCategory = 'ROOM';
    const requirements = { laboratoryMandatory: true };
    const result = resourceCompatibilityService.checkCompatibility(mockResource, requirements);
    expect(result.compatible).toBe(false);
    expect(result.reasons[0]).toMatch(/Session requires a laboratory/);
  });

  test('Resource availability should return true when available', () => {
    const periodId = mockResource.availability[0].periodIds[0];
    const isAvail = resourceCompatibilityService.isResourceAvailableAt(mockResource, 'Monday', periodId);
    expect(isAvail).toBe(true);
  });

  test('Resource availability should return false when unavailable', () => {
    const missingPeriodId = new mongoose.Types.ObjectId();
    const isAvail = resourceCompatibilityService.isResourceAvailableAt(mockResource, 'Monday', missingPeriodId);
    expect(isAvail).toBe(false);
  });
});
