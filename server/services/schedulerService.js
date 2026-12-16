const mongoose = require('mongoose');
const { CollegeConfig } = require('../models/CollegeConfig');
const { Faculty, FacultyAvailability, FacultyLeave } = require('../models/Faculty');
const { Division, Batch, Semester } = require('../models/AcademicHierarchy');
const Resource = require('../models/Resource');
const { TeachingSession, Subject } = require('../models/Subject');
const Constraint = require('../models/Constraint');

/**
 * Normalizes all database entities into a deterministic JSON structure
 * suitable for the Python OR-Tools solver.
 */
async function buildSchedulerInput(academicContext) {
  const { semesterId, divisionIds } = academicContext;

  // 1. Configuration
  const config = await mongoose.model('CollegeConfig').findOne({ isActive: true }).lean();
  if (!config) throw new Error("No active CollegeConfig found.");

  // 2. Faculty
  const facultyList = await Faculty.find({ isActive: true }).lean();
  const availability = await FacultyAvailability.find().lean();
  const leaves = await FacultyLeave.find({ status: 'APPROVED' }).lean();

  const normalizedFaculty = facultyList.map(f => {
    const avail = availability.find(a => a.facultyId.toString() === f._id.toString());
    const facLeaves = leaves.filter(l => l.facultyId.toString() === f._id.toString());
    
    return {
      id: f._id.toString(),
      name: f.name,
      departmentId: f.departmentId.toString(),
      maxHoursPerDay: f.maxHoursPerDay,
      maxHoursPerWeek: f.maxHoursPerWeek,
      maxConsecutivePeriods: f.maxConsecutivePeriods,
      requiresBreak: f.requiresBreak,
      minBreaksPerDay: f.minBreaksPerDay,
      minBreakDurationMinutes: f.minBreakDurationMinutes,
      preferredBreakPeriods: f.preferredBreakPeriods || [],
      mandatoryBreakPeriods: f.mandatoryBreakPeriods || [],
      preferredTeachingPeriods: f.preferredTeachingPeriods || [],
      availability: avail ? avail.schedule : [], // { day, availablePeriods: [] }
      leaves: facLeaves.map(l => ({
        date: l.date.toISOString().split('T')[0],
        type: l.type,
        fromPeriod: l.fromPeriod,
        toPeriod: l.toPeriod
      }))
    };
  });

  // 3. Academic Structure
  const divisions = await Division.find({ _id: { $in: divisionIds }, isActive: true }).lean();
  const batches = await Batch.find({ divisionId: { $in: divisionIds }, isActive: true }).lean();

  // 4. Resources
  const resources = await Resource.find({ isActive: true }).lean();
  const normalizedResources = resources.map(r => ({
    id: r._id.toString(),
    name: r.name,
    resourceTypeId: r.resourceTypeId.toString(),
    resourceCategory: r.resourceCategory,
    capacity: r.capacity,
    availability: r.availability || [],
    equipmentIds: (r.equipmentIds || []).map(e => e.toString()),
    workstations: r.workstations || 0,
    maxSimultaneousBatches: r.maxSimultaneousBatches || 1
  }));

  // 5. Teaching Sessions
  const sessions = await TeachingSession.find({
    divisionId: { $in: divisionIds }
  }).lean();

  const normalizedSessions = sessions.map(s => ({
    id: s._id.toString(),
    subjectId: s.subjectId.toString(),
    divisionId: s.divisionId.toString(),
    batchId: s.batchId ? s.batchId.toString() : null,
    sessionIndex: s.sessionIndex,
    type: s.type,
    durationPeriods: s.durationPeriods,
    eligibleFacultyIds: (s.eligibleFacultyIds || []).map(f => f.toString()),
    resourceRequirement: {
      resourceTypeId: s.requiredResourceTypeId ? s.requiredResourceTypeId.toString() : null,
      minimumCapacity: s.minimumCapacity || 0,
      requiredEquipmentIds: (s.requiredEquipmentIds || []).map(e => e.toString()),
      laboratoryMandatory: s.laboratoryMandatory,
      preferredResourceId: s.preferredResourceId ? s.preferredResourceId.toString() : null,
      minimumWorkstations: s.minimumWorkstations || 0,
      requiredSimultaneousBatches: s.requiredSimultaneousBatches || 1
    }
  }));

  // 6. Constraints
  const constraints = await Constraint.find({ status: 'ACTIVE' }).lean();
  const normalizedConstraints = constraints.map(c => ({
    id: c._id.toString(),
    code: c.code,
    type: c.type,
    scope: c.scope,
    target: c.target || {},
    parameters: c.parameters || {},
    priority: c.priority || 1,
    weight: c.weight || 1
  }));

  return {
    configuration: {
      days: config.workingDays || [],
      periods: config.periods.filter(p => p.enabled && p.type === 'TEACHING').map(p => ({
        id: p._id ? p._id.toString() : p.name, // Usually periods don't have ObjectIds if they are subdocs, use name as fallback
        name: p.name,
        startTime: p.startTime,
        endTime: p.endTime,
        durationMinutes: p.durationMinutes
      })),
      breaks: config.breaks.map(b => ({
        id: b._id ? b._id.toString() : b.name,
        name: b.name,
        startTime: b.startTime,
        endTime: b.endTime
      }))
    },
    faculty: normalizedFaculty,
    divisions: divisions.map(d => ({ id: d._id.toString(), name: d.name })),
    batches: batches.map(b => ({ id: b._id.toString(), name: b.name, divisionId: b.divisionId.toString() })),
    sessions: normalizedSessions,
    resources: normalizedResources,
    constraints: normalizedConstraints
  };
}

module.exports = {
  buildSchedulerInput
};
