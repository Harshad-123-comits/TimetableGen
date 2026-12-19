const path = require('path');
const { createObjectCsvStringifier } = require('csv-writer');
const PDFDocument = require('pdfkit');
const ExamConfig = require('../models/ExamConfig');
const ExamSession = require('../models/ExamSession');
const ExamTimetable = require('../models/ExamTimetable');
const { Subject } = require('../models/Subject');
const Resource = require('../models/Resource');
const { Faculty } = require('../models/Faculty');
const TimetableAuditLog = require('../models/TimetableAuditLog');
const { getConstraintModel } = require('./geminiConfig');
const { GoogleGenAI } = require('@google/genai');

const EXAM_SOLVER_PATH = path.resolve(__dirname, '../../scheduler/exam_solver.py');
const SUPPORTED_EXAM_RULE_CODES = new Set([
  'MIN_GAP_DAYS',
  'MAX_EXAMS_PER_DAY',
  'AVOID_DATE',
  'AVOID_AFTERNOON',
  'PREFER_MORNING',
  'INVIGILATOR_MAX_DUTIES',
]);

function getExamDatesList(startDate, endDate, excludedDates = []) {
  if (!startDate || !endDate) return [];
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return [];

  const excludedSet = new Set((excludedDates || []).map((d) => String(d).trim()));
  const result = [];
  const cur = new Date(start);
  let dayIdx = 0;
  while (cur <= end && dayIdx < 120) {
    const iso = cur.toISOString().slice(0, 10);
    if (!excludedSet.has(iso)) {
      result.push({ date: iso, dayIndex: dayIdx });
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
    dayIdx += 1;
  }
  return result;
}

async function getExamSetupSummary({ academicYearId, semesterId, departmentId, years = [] }) {
  const subjectFilter = { isActive: true };
  if (departmentId) subjectFilter.departmentId = departmentId;
  if (semesterId) subjectFilter.semesterId = semesterId;
  const yearList = Array.isArray(years) ? years.filter(Boolean) : [];
  if (yearList.length > 0) {
    subjectFilter.$or = [
      { year: { $in: yearList } },
      { year: { $exists: false } },
      { year: '' },
      { year: null },
    ];
  }

  const [subjects, resources, faculty, existingConfig] = await Promise.all([
    Subject.find(subjectFilter).select('name code type year eligibleFacultyIds').lean(),
    Resource.find({ isActive: true, resourceCategory: { $in: ['ROOM', 'LAB'] } })
      .select('name code resourceCategory capacity examSeatingCapacity departmentId')
      .lean(),
    Faculty.find({ isActive: true }).select('name employeeId departmentId').lean(),
    departmentId && semesterId
      ? ExamConfig.findOne({ departmentId, semesterId }).sort({ updatedAt: -1 }).lean()
      : Promise.resolve(null),
  ]);

  let sessions = [];
  if (existingConfig?._id) {
    sessions = await ExamSession.find({ examConfigId: existingConfig._id, isActive: true })
      .populate('subjectId', 'name code year')
      .lean();
  }

  return {
    subjects,
    rooms: resources.map((r) => ({
      ...r,
      seatingCapacity: r.examSeatingCapacity || r.capacity || 30,
    })),
    faculty,
    config: existingConfig,
    sessions,
    academicYearId,
  };
}

async function saveExamSetup(payload, userId) {
  const {
    configId,
    academicYearId,
    semesterId,
    departmentId,
    years = [],
    startDate,
    endDate,
    excludedDates = [],
    slots = [],
    roomIds = [],
    invigilatorPoolIds = [],
    maxDutiesPerFaculty = 4,
    minGapDaysBetweenExams = 0,
    rules,
    exams = [],
  } = payload;

  let config;
  if (configId) {
    config = await ExamConfig.findByIdAndUpdate(
      configId,
      {
        academicYearId,
        semesterId,
        departmentId,
        years,
        startDate,
        endDate,
        excludedDates,
        slots,
        roomIds,
        invigilatorPoolIds,
        maxDutiesPerFaculty,
        minGapDaysBetweenExams,
        ...(Array.isArray(rules) ? { rules } : {}),
      },
      { new: true }
    );
  } else {
    config = await ExamConfig.create({
      academicYearId,
      semesterId,
      departmentId,
      years,
      startDate,
      endDate,
      excludedDates,
      slots,
      roomIds,
      invigilatorPoolIds,
      maxDutiesPerFaculty,
      minGapDaysBetweenExams,
      rules: Array.isArray(rules) ? rules : [],
      createdBy: userId,
    });
  }

  if (Array.isArray(exams) && exams.length > 0) {
    await ExamSession.deleteMany({ examConfigId: config._id });
    const docs = exams.map((ex) => ({
      examConfigId: config._id,
      subjectId: ex.subjectId,
      departmentId,
      semesterId,
      year: ex.year || years[0] || 'General',
      groupKey: ex.groupKey || 'ALL',
      studentCount: Number(ex.studentCount || 60),
      durationMinutes: Number(ex.durationMinutes || 180),
      invigilatorsPerRoom: Number(ex.invigilatorsPerRoom || 1),
      teachingFacultyIds: ex.teachingFacultyIds || [],
      isActive: true,
    }));
    await ExamSession.insertMany(docs);
  }

  const savedSessions = await ExamSession.find({ examConfigId: config._id, isActive: true })
    .populate('subjectId', 'name code year')
    .lean();

  return { config, sessions: savedSessions };
}

function parseExamRuleLocally(text) {
  const lower = String(text || '').toLowerCase().trim();
  const dateMatch = lower.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if ((lower.includes('avoid') || lower.includes('no exam') || lower.includes('skip')) && dateMatch) {
    return {
      code: 'AVOID_DATE',
      type: 'HARD',
      weight: 10,
      params: { date: dateMatch[1] },
      humanSummary: `Do not schedule any exams on ${dateMatch[1]} (HARD).`,
      supportedBySolver: true,
    };
  }
  const gapMatch = lower.match(/(\d+)\s*(?:gap|day)/);
  if (lower.includes('gap') || lower.includes('between')) {
    const days = gapMatch ? Number(gapMatch[1]) : 1;
    return {
      code: 'MIN_GAP_DAYS',
      type: lower.includes('prefer') ? 'SOFT' : 'HARD',
      weight: 8,
      params: { days },
      humanSummary: `Ensure at least ${days} gap day(s) between exams of the same year/group.`,
      supportedBySolver: true,
    };
  }
  const maxDayMatch = lower.match(/max(?:imum)?\s*(\d+)\s*exam/);
  if (maxDayMatch) {
    const maximum = Number(maxDayMatch[1]);
    return {
      code: 'MAX_EXAMS_PER_DAY',
      type: 'HARD',
      weight: 9,
      params: { maximum },
      humanSummary: `Allow at most ${maximum} exam(s) per day per year.`,
      supportedBySolver: true,
    };
  }
  if (lower.includes('morning') || lower.includes('no afternoon') || lower.includes('avoid afternoon')) {
    const isHard = lower.includes('must') || lower.includes('no afternoon') || lower.includes('never');
    return {
      code: isHard ? 'AVOID_AFTERNOON' : 'PREFER_MORNING',
      type: isHard ? 'HARD' : 'SOFT',
      weight: 6,
      params: {},
      humanSummary: isHard
        ? 'Only schedule exams in the morning slot (HARD).'
        : 'Prefer morning slots over afternoon slots (SOFT).',
      supportedBySolver: true,
    };
  }
  return {
    code: 'UNSUPPORTED_RULE',
    type: 'SOFT',
    weight: 5,
    params: { originalText: text },
    humanSummary: `Unsupported custom rule: "${text}". Solver will not enforce this automatically.`,
    supportedBySolver: false,
  };
}

async function parseExamRuleWithAi(prompt) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey && apiKey !== 'your_gemini_api_key_here' && process.env.NODE_ENV !== 'test') {
    try {
      const ai = new GoogleGenAI({ apiKey });
      const res = await ai.models.generateContent({
        model: getConstraintModel(),
        contents: `Convert this exam scheduling rule into JSON with keys code (one of MIN_GAP_DAYS, MAX_EXAMS_PER_DAY, AVOID_DATE, AVOID_AFTERNOON, PREFER_MORNING, UNSUPPORTED_RULE), type (HARD or SOFT), weight (1-10), params (object), humanSummary (string). Rule: "${prompt}"`,
      });
      const parsed = JSON.parse(String(res.text || '').replace(/```json|```/g, '').trim());
      if (parsed?.code) {
        return {
          ...parsed,
          supportedBySolver: SUPPORTED_EXAM_RULE_CODES.has(parsed.code),
        };
      }
    } catch {
      // Fallback cleanly to deterministic rule parser
    }
  }
  return parseExamRuleLocally(prompt);
}

async function runExamPrecheck(configId) {
  const config = await ExamConfig.findById(configId).lean();
  if (!config) {
    const err = new Error('Exam config not found');
    err.statusCode = 404;
    throw err;
  }

  const [sessions, rooms, invigilators] = await Promise.all([
    ExamSession.find({ examConfigId: config._id, isActive: true }).populate('subjectId', 'name code').lean(),
    Resource.find({ _id: { $in: config.roomIds || [] }, isActive: true }).lean(),
    Faculty.find({ _id: { $in: config.invigilatorPoolIds || [] }, isActive: true }).lean(),
  ]);

  const errors = [];
  const warnings = [];
  const dates = getExamDatesList(config.startDate, config.endDate, config.excludedDates);
  const slots = config.slots || [];

  if (dates.length === 0) {
    errors.push({
      severity: 'ERROR',
      code: 'NO_EXAM_DATES',
      message: 'No usable exam dates found between startDate and endDate after exclusions.',
      suggestedFix: 'Adjust startDate/endDate or remove excluded dates.',
    });
  }
  if (slots.length === 0) {
    errors.push({
      severity: 'ERROR',
      code: 'NO_EXAM_SLOTS',
      message: 'At least one exam slot per day must be configured.',
      suggestedFix: 'Add Morning / Afternoon exam slots.',
    });
  }
  if (sessions.length === 0) {
    errors.push({
      severity: 'ERROR',
      code: 'NO_EXAM_SESSIONS',
      message: 'No exam subjects selected to schedule.',
      suggestedFix: 'Select subjects and set student counts in Exam Setup.',
    });
  }
  if (rooms.length === 0) {
    errors.push({
      severity: 'ERROR',
      code: 'NO_EXAM_ROOMS',
      message: 'No examination rooms selected.',
      suggestedFix: 'Select one or more rooms in Exam Setup.',
    });
  }

  const totalSeating = rooms.reduce((sum, r) => sum + (r.examSeatingCapacity || r.capacity || 0), 0);
  for (const s of sessions) {
    if (rooms.length > 0 && s.studentCount > totalSeating) {
      errors.push({
        severity: 'ERROR',
        code: 'INSUFFICIENT_ROOM_SEATING',
        message: `Exam ${s.subjectId?.code || s.subjectId?.name} has ${s.studentCount} students but selected rooms hold ${totalSeating}.`,
        suggestedFix: 'Select additional examination rooms.',
      });
    }
  }

  const minInvigRequired = sessions.reduce((sum, s) => sum + (s.invigilatorsPerRoom || 1), 0);
  const maxDutiesTotal = invigilators.length * (config.maxDutiesPerFaculty || 4);
  if (sessions.length > 0 && maxDutiesTotal < minInvigRequired) {
    errors.push({
      severity: 'ERROR',
      code: 'INSUFFICIENT_INVIGILATORS',
      message: `Selected invigilators support ${maxDutiesTotal} duties total, below minimum ${minInvigRequired} needed.`,
      suggestedFix: 'Add more faculty to invigilator pool or raise max duties per faculty.',
    });
  }

  if (dates.length > 0 && slots.length > 0) {
    const byYear = new Map();
    for (const s of sessions) {
      byYear.set(s.year || 'General', (byYear.get(s.year || 'General') || 0) + 1);
    }
    const minGap = config.minGapDaysBetweenExams || 0;
    const totalDaySpan = dates[dates.length - 1].dayIndex - dates[0].dayIndex + 1;
    for (const [yr, cnt] of byYear.entries()) {
      if (cnt > dates.length * slots.length) {
        errors.push({
          severity: 'ERROR',
          code: 'INSUFFICIENT_SLOTS_FOR_YEAR',
          message: `${yr} has ${cnt} exams but only ${dates.length * slots.length} total exam slots.`,
          suggestedFix: 'Extend exam end date or add another daily slot.',
        });
      }
      const neededSpan = (cnt - 1) * minGap + cnt;
      if (minGap > 0 && neededSpan > totalDaySpan) {
        errors.push({
          severity: 'ERROR',
          code: 'INSUFFICIENT_DAYS_FOR_GAP',
          message: `${yr} needs at least ${neededSpan} calendar days for ${cnt} exams with ${minGap} gap day(s).`,
          suggestedFix: 'Extend exam end date or reduce min gap days.',
        });
      }
    }
  }

  const unsupportedRules = (config.rules || []).filter((r) => r.supportedBySolver === false);
  if (unsupportedRules.length > 0) {
    warnings.push({
      severity: 'WARNING',
      code: 'UNSUPPORTED_RULES_PRESENT',
      message: `${unsupportedRules.length} custom rule(s) cannot be automatically enforced by CP-SAT.`,
      suggestedFix: 'Remove unsupported rules or adjust schedule manually in review.',
    });
  }

  return {
    canGenerate: errors.length === 0,
    errors,
    warnings,
    summary: {
      examDateCount: dates.length,
      slotCount: slots.length,
      examCount: sessions.length,
      roomCount: rooms.length,
      totalSeatingCapacity: totalSeating,
      invigilatorCount: invigilators.length,
    },
  };
}

async function buildExamSolverInput(configId, lockedEntries = []) {
  const config = await ExamConfig.findById(configId).lean();
  if (!config) {
    const err = new Error('Exam config not found');
    err.statusCode = 404;
    throw err;
  }

  const [sessions, rooms, invigilators] = await Promise.all([
    ExamSession.find({ examConfigId: config._id, isActive: true }).populate('subjectId', 'name code eligibleFacultyIds').lean(),
    Resource.find({ _id: { $in: config.roomIds || [] }, isActive: true }).lean(),
    Faculty.find({ _id: { $in: config.invigilatorPoolIds || [] }, isActive: true }).lean(),
  ]);

  const lockMap = new Map(
    (lockedEntries || [])
      .filter((e) => e.locked)
      .map((e) => [
        String(e.examSessionId),
        {
          date: e.date,
          slotId: e.slotId,
          roomIds: (e.roomAllocations || []).map((ra) => String(ra.resourceId)),
          invigilatorIds: (e.roomAllocations || []).flatMap((ra) => (ra.invigilatorIds || []).map(String)),
        },
      ])
  );

  const dates = getExamDatesList(config.startDate, config.endDate, config.excludedDates);

  return {
    configDoc: config,
    solverInput: {
      examDates: dates,
      slots: (config.slots || []).map((s, idx) => ({
        id: s.id,
        name: s.name,
        startTime: s.startTime,
        endTime: s.endTime,
        slotIndex: idx,
      })),
      rooms: rooms.map((r) => ({
        id: String(r._id),
        name: r.name,
        seatingCapacity: r.examSeatingCapacity || r.capacity || 30,
      })),
      invigilators: invigilators.map((f) => ({
        id: String(f._id),
        name: f.name,
        departmentId: f.departmentId ? String(f.departmentId) : null,
        maxDuties: config.maxDutiesPerFaculty || 4,
      })),
      exams: sessions.map((s) => ({
        id: String(s._id),
        subjectId: String(s.subjectId?._id || s.subjectId),
        subjectName: s.subjectId?.name || 'Subject',
        subjectCode: s.subjectId?.code || '',
        year: s.year || 'General',
        groupKey: s.groupKey || 'ALL',
        studentCount: s.studentCount || 60,
        invigilatorsPerRoom: s.invigilatorsPerRoom || 1,
        teachingFacultyIds: (
          (s.teachingFacultyIds && s.teachingFacultyIds.length > 0 ? s.teachingFacultyIds : s.subjectId?.eligibleFacultyIds) || []
        ).map(String),
        locked: lockMap.get(String(s._id)) || null,
      })),
      config: {
        minGapDays: config.minGapDaysBetweenExams || 0,
        allowRoomSplitting: true,
        maxDutiesPerFaculty: config.maxDutiesPerFaculty || 4,
        timeLimitSeconds: 20,
      },
      rules: (config.rules || []).filter((r) => r.supportedBySolver !== false),
    },
  };
}

function formatExamRecordsForView(examTimetable, view = 'date', facultyNameMap = new Map()) {
  const entries = examTimetable.entries || [];
  const rows = [];

  if (view === 'invigilator') {
    for (const e of entries) {
      for (const ra of e.roomAllocations || []) {
        for (const invId of ra.invigilatorIds || []) {
          rows.push({
            groupKey: facultyNameMap.get(String(invId)) || String(invId),
            date: e.date,
            slot: `${e.slotName || e.slotId} (${e.startTime || ''}-${e.endTime || ''})`,
            year: e.year,
            subject: `${e.subjectCode || ''} ${e.subjectName || ''}`.trim(),
            room: `${ra.roomName || ra.resourceId} (${ra.allocatedStudents} seats)`,
            invigilators: facultyNameMap.get(String(invId)) || String(invId),
          });
        }
      }
    }
    rows.sort((a, b) => a.groupKey.localeCompare(b.groupKey) || a.date.localeCompare(b.date));
    return rows;
  }

  for (const e of entries) {
    const roomText = (e.roomAllocations || [])
      .map((ra) => `${ra.roomName || ra.resourceId} (${ra.allocatedStudents})`)
      .join('; ');
    const invText = (e.roomAllocations || [])
      .flatMap((ra) => (ra.invigilatorIds || []).map((id) => facultyNameMap.get(String(id)) || String(id)))
      .join('; ');

    if (view === 'room') {
      for (const ra of e.roomAllocations || []) {
        rows.push({
          groupKey: ra.roomName || String(ra.resourceId),
          date: e.date,
          slot: `${e.slotName || e.slotId} (${e.startTime || ''}-${e.endTime || ''})`,
          year: e.year,
          subject: `${e.subjectCode || ''} ${e.subjectName || ''}`.trim(),
          room: `${ra.roomName || ra.resourceId} (${ra.allocatedStudents} seats)`,
          invigilators: (ra.invigilatorIds || []).map((id) => facultyNameMap.get(String(id)) || String(id)).join('; '),
        });
      }
    } else {
      rows.push({
        groupKey: view === 'year' ? e.year : e.date,
        date: e.date,
        slot: `${e.slotName || e.slotId} (${e.startTime || ''}-${e.endTime || ''})`,
        year: e.year,
        subject: `${e.subjectCode || ''} ${e.subjectName || ''}`.trim(),
        room: roomText || 'Unassigned',
        invigilators: invText || 'None',
      });
    }
  }

  rows.sort((a, b) => a.groupKey.localeCompare(b.groupKey) || a.date.localeCompare(b.date) || a.slot.localeCompare(b.slot));
  return rows;
}

async function generateExamCsv(examTimetable, view = 'date') {
  const facultyDocs = await Faculty.find({}).select('name').lean();
  const facMap = new Map(facultyDocs.map((f) => [String(f._id), f.name]));
  const rows = formatExamRecordsForView(examTimetable, view, facMap);

  const csvStringifier = createObjectCsvStringifier({
    header: [
      { id: 'groupKey', title: view.toUpperCase() },
      { id: 'date', title: 'Date' },
      { id: 'slot', title: 'Slot' },
      { id: 'year', title: 'Year' },
      { id: 'subject', title: 'Subject' },
      { id: 'room', title: 'Rooms (Seats)' },
      { id: 'invigilators', title: 'Invigilators' },
    ],
  });

  let csv = `"Exam Timetable Version","${examTimetable.version}"\n"Status","${examTimetable.status}"\n"View","${view}"\n\n`;
  csv += csvStringifier.getHeaderString();
  if (rows.length > 0) {
    csv += csvStringifier.stringifyRecords(rows);
  }
  return csv;
}

async function generateExamPdf(examTimetable, stream, view = 'date') {
  const facultyDocs = await Faculty.find({}).select('name').lean();
  const facMap = new Map(facultyDocs.map((f) => [String(f._id), f.name]));
  const rows = formatExamRecordsForView(examTimetable, view, facMap);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 36, size: 'A4', layout: 'landscape' });
    stream.on('finish', resolve);
    doc.on('error', reject);
    doc.pipe(stream);

    doc.fontSize(18).text(`Exam Timetable (${view.toUpperCase()} View)`, { align: 'center' });
    doc.fontSize(10).text(`Status: ${examTimetable.status} | Version: v${examTimetable.version}`, { align: 'center' });
    doc.moveDown();

    if (rows.length === 0) {
      doc.fontSize(12).text('No scheduled exam entries.', { align: 'center' });
      doc.end();
      return;
    }

    let y = doc.y;
    const widths = [110, 85, 130, 80, 150, 120, 100];
    const headers = [view.toUpperCase(), 'Date', 'Slot', 'Year', 'Subject', 'Rooms', 'Invigilators'];

    const drawRow = (cols, bold = false) => {
      if (y > doc.page.height - 50) {
        doc.addPage();
        y = 36;
      }
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5);
      let x = 36;
      cols.forEach((txt, idx) => {
        doc.rect(x, y, widths[idx], 24).stroke();
        doc.text(String(txt || ''), x + 4, y + 6, { width: widths[idx] - 8, height: 16 });
        x += widths[idx];
      });
      y += 24;
    };

    drawRow(headers, true);
    for (const r of rows) {
      drawRow([r.groupKey, r.date, r.slot, r.year, r.subject, r.room, r.invigilators], false);
    }
    doc.end();
  });
}

async function logExamAudit({ timetableId, version, userId, action, oldStatus, newStatus, details }) {
  return TimetableAuditLog.create({
    entityType: 'EXAM',
    timetableId,
    version,
    userId,
    action,
    oldStatus,
    newStatus,
    details,
  });
}

module.exports = {
  EXAM_SOLVER_PATH,
  getExamDatesList,
  getExamSetupSummary,
  saveExamSetup,
  parseExamRuleWithAi,
  runExamPrecheck,
  buildExamSolverInput,
  generateExamCsv,
  generateExamPdf,
  logExamAudit,
  ExamTimetable,
};
