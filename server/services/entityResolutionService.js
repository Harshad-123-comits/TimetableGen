const SubjectModule = require('../models/Subject');
const Subject = SubjectModule.Subject || SubjectModule;
const FacultyModule = require('../models/Faculty');
const Faculty = FacultyModule.Faculty || FacultyModule;
const Resource = require('../models/Resource');
const CollegeConfig = require('../models/CollegeConfig');

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function createEntity(type, text) {
  return {
    type,
    rawText: text,
    status: 'UNRESOLVED',
    resolvedId: null,
    matches: [],
  };
}

async function resolveEntities(proposal, academicContext = {}) {
  const entities = [];
  const entityMap = new Map();

  const addEntity = (type, text) => {
    if (!text) return;
    const key = `${type}:${text}`;
    if (!entityMap.has(key)) {
      const ent = createEntity(type, text);
      entities.push(ent);
      entityMap.set(key, ent);
    }
  };

  (proposal.entries || []).forEach((entry) => {
    if (entry.subjectReference?.text) addEntity('SUBJECT', entry.subjectReference.text);
    if (entry.facultyReference?.text) addEntity('FACULTY', entry.facultyReference.text);
    if (entry.roomReference?.text) addEntity('RESOURCE', entry.roomReference.text);
    if (entry.startPeriodReference?.text) addEntity('PERIOD', entry.startPeriodReference.text);
    if (entry.day) addEntity('DAY', entry.day);
  });

  const config = await CollegeConfig.findOne({ isActive: true }).lean();

  for (const ent of entities) {
    let matches = [];
    const regex = new RegExp(escapeRegex(ent.rawText), 'i');

    if (ent.type === 'SUBJECT') {
      const filter = { isActive: true, $or: [{ name: regex }, { code: regex }] };
      if (academicContext.departmentId) filter.departmentId = academicContext.departmentId;
      matches = await Subject.find(filter).lean();
    } else if (ent.type === 'FACULTY') {
      matches = await Faculty.find({
        isActive: true,
        $or: [{ name: regex }, { employeeId: regex }],
      }).lean();
    } else if (ent.type === 'RESOURCE') {
      matches = await Resource.find({
        isActive: true,
        $or: [{ name: regex }, { code: regex }],
      }).lean();
    } else if (ent.type === 'DAY') {
      if (config && Array.isArray(config.workingDays)) {
        const matchingDay = config.workingDays.find(
          (d) =>
            d.toLowerCase() === ent.rawText.toLowerCase() ||
            d.toLowerCase().startsWith(ent.rawText.toLowerCase())
        );
        if (matchingDay) {
          ent.status = 'RESOLVED';
          ent.resolvedValue = matchingDay;
        }
      }
      continue;
    } else if (ent.type === 'PERIOD') {
      if (config && Array.isArray(config.periods)) {
        const matchingPeriod = config.periods.find(
          (p) =>
            p.startTime?.includes(ent.rawText) ||
            p.name?.toLowerCase().includes(ent.rawText.toLowerCase())
        );
        if (matchingPeriod) {
          ent.status = 'RESOLVED';
          ent.resolvedValue = matchingPeriod.id || (matchingPeriod._id ? matchingPeriod._id.toString() : matchingPeriod.name);
        }
      }
      continue;
    }

    if (matches.length === 1) {
      ent.status = 'RESOLVED';
      ent.resolvedId = matches[0]._id;
      ent.matches = [{ id: matches[0]._id, name: matches[0].name || matches[0].code }];
    } else if (matches.length > 1) {
      ent.status = 'AMBIGUOUS';
      ent.matches = matches.map((m) => ({ id: m._id, name: m.name || m.code }));
    } else {
      ent.status = 'UNRESOLVED';
    }
  }

  return entities;
}

module.exports = {
  resolveEntities,
};
