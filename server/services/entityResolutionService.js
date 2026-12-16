const Subject = require('../models/Subject');
const Faculty = require('../models/Faculty');
const Resource = require('../models/Resource');
const CollegeConfig = require('../models/CollegeConfig');

function createEntity(type, text) {
  return {
    type,
    rawText: text,
    status: 'UNRESOLVED',
    resolvedId: null,
    matches: []
  };
}

async function resolveEntities(proposal, academicContext) {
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

  proposal.entries.forEach(entry => {
    if (entry.subjectReference?.text) addEntity('SUBJECT', entry.subjectReference.text);
    if (entry.facultyReference?.text) addEntity('FACULTY', entry.facultyReference.text);
    if (entry.roomReference?.text) addEntity('RESOURCE', entry.roomReference.text);
    if (entry.startPeriodReference?.text) addEntity('PERIOD', entry.startPeriodReference.text);
    if (entry.day) addEntity('DAY', entry.day);
  });

  const config = await CollegeConfig.findOne().sort({ effectiveFrom: -1 });

  for (const ent of entities) {
    let matches = [];
    const regex = new RegExp(ent.rawText, 'i');

    if (ent.type === 'SUBJECT') {
      matches = await Subject.find({ name: regex, departmentId: academicContext.departmentId });
    } else if (ent.type === 'FACULTY') {
      matches = await Faculty.find({ 
        $or: [{ name: regex }, { code: regex }] 
      });
    } else if (ent.type === 'RESOURCE') {
      matches = await Resource.find({ 
        $or: [{ name: regex }, { roomNumber: regex }] 
      });
    } else if (ent.type === 'DAY') {
      if (config) {
        const matchingDay = config.workingDays.find(d => d.toLowerCase() === ent.rawText.toLowerCase() || d.toLowerCase().startsWith(ent.rawText.toLowerCase()));
        if (matchingDay) {
          ent.status = 'RESOLVED';
          ent.resolvedValue = matchingDay;
        }
      }
      continue;
    } else if (ent.type === 'PERIOD') {
      if (config) {
        const matchingPeriod = config.periods.find(p => p.startTime.includes(ent.rawText) || p.name.toLowerCase().includes(ent.rawText.toLowerCase()));
        if (matchingPeriod) {
          ent.status = 'RESOLVED';
          ent.resolvedValue = matchingPeriod.id;
        }
      }
      continue;
    }

    if (matches.length === 1) {
      ent.status = 'RESOLVED';
      ent.resolvedId = matches[0]._id;
      ent.matches = [{ id: matches[0]._id, name: matches[0].name || matches[0].roomNumber }];
    } else if (matches.length > 1) {
      ent.status = 'AMBIGUOUS';
      ent.matches = matches.map(m => ({ id: m._id, name: m.name || m.roomNumber }));
    } else {
      ent.status = 'UNRESOLVED';
    }
  }

  // Session matching logic could be added here if needed to map an entry to a specific TeachingSession
  // For now, this baseline entity resolution is sufficient to show the Admin what is matched.
  
  return entities;
}

module.exports = {
  resolveEntities
};
