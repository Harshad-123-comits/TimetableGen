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
        const needle = String(ent.rawText || '').trim().toLowerCase();
        const exactDays = config.workingDays.filter((d) => d.toLowerCase() === needle);
        const dayMatches = exactDays.length > 0
          ? exactDays
          : config.workingDays.filter((d) => d.toLowerCase().startsWith(needle));
        if (dayMatches.length === 1) {
          ent.status = 'RESOLVED';
          ent.resolvedValue = dayMatches[0];
          ent.matches = [{ id: dayMatches[0], name: dayMatches[0] }];
        } else if (dayMatches.length > 1) {
          ent.status = 'AMBIGUOUS';
          ent.matches = dayMatches.map((d) => ({ id: d, name: d }));
        }
      }
      continue;
    } else if (ent.type === 'PERIOD') {
      if (config && Array.isArray(config.periods)) {
        const needle = String(ent.rawText || '').trim().toLowerCase();
        const exactPeriods = config.periods.filter(
          (p) =>
            p.id?.toLowerCase() === needle ||
            p.name?.toLowerCase() === needle ||
            p.startTime?.toLowerCase() === needle
        );
        const periodMatches = exactPeriods.length > 0
          ? exactPeriods
          : config.periods.filter(
              (p) =>
                p.startTime?.includes(ent.rawText) ||
                p.name?.toLowerCase().includes(needle)
            );
        if (periodMatches.length === 1) {
          const matchingPeriod = periodMatches[0];
          ent.status = 'RESOLVED';
          ent.resolvedValue = matchingPeriod.id || (matchingPeriod._id ? matchingPeriod._id.toString() : matchingPeriod.name);
          ent.matches = [{ id: ent.resolvedValue, name: matchingPeriod.name || matchingPeriod.startTime }];
        } else if (periodMatches.length > 1) {
          ent.status = 'AMBIGUOUS';
          ent.matches = periodMatches.map((p) => ({
            id: p.id || (p._id ? p._id.toString() : p.name),
            name: `${p.name || p.id} (${p.startTime || ''})`.trim(),
          }));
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
