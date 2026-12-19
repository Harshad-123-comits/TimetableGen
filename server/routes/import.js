const express = require('express');
const router = express.Router();
const multer = require('multer');
const { protect, authorize } = require('../middleware/authMiddleware');
const { expensiveLimiter } = require('../middleware/rateLimitMiddleware');
const { AppError, sendError } = require('../middleware/errorMiddleware');
const ImportSession = require('../models/ImportSession');
const Timetable = require('../models/Timetable');
const TimetableAuditLog = require('../models/TimetableAuditLog');
const { Division } = require('../models/AcademicHierarchy');
const { Subject } = require('../models/Subject');
const { Faculty } = require('../models/Faculty');
const Resource = require('../models/Resource');
const { processImage, processPdf } = require('../services/visionOcrService');
const { generateImportProposal } = require('../services/timetableImportGeminiService');
const { resolveEntities } = require('../services/entityResolutionService');
const { validateTimetableHardened, timeToMinutes } = require('../services/timetableValidator');
const { buildSchedulerInput } = require('../services/schedulerService');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('image/') || file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type'), false);
    }
  },
});

const csvUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

function parseCsvText(csvText) {
  let text = String(csvText || '');
  // Strip UTF-8 BOM if present
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
  }
  const records = [];
  let row = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      row.push(current.trim());
      current = '';
    } else if ((ch === '\r' || ch === '\n') && !inQuotes) {
      if (ch === '\r' && text[i + 1] === '\n') {
        i += 1;
      }
      row.push(current.trim());
      current = '';
      if (row.some((cell) => cell !== '') && !row[0].startsWith('#')) {
        records.push(row);
      }
      row = [];
    } else {
      current += ch;
    }
  }
  row.push(current.trim());
  if (row.some((cell) => cell !== '') && !row[0].startsWith('#')) {
    records.push(row);
  }

  if (records.length < 2) return [];
  const headers = records[0].map((h) => h.trim());
  const rows = [];
  for (let i = 1; i < records.length; i += 1) {
    const cols = records[i];
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? '';
    });
    rows.push(obj);
  }
  return rows;
}

router.post(
  '/timetable',
  protect,
  expensiveLimiter,
  authorize('ADMIN', 'HOD'),
  upload.single('file'),
  async (req, res) => {
    try {
      if (!req.file) {
        return sendError(res, 400, 'NO_FILE_UPLOADED', 'No file uploaded');
      }

      let academicContext;
      try {
        academicContext = JSON.parse(req.body.academicContext || '{}');
      } catch {
        return sendError(res, 400, 'INVALID_ACADEMIC_CONTEXT', 'Invalid academic context');
      }

      if (
        (!Array.isArray(academicContext.divisionIds) || academicContext.divisionIds.length === 0) &&
        academicContext.departmentId &&
        academicContext.semesterId
      ) {
        const divs = await Division.find({
          departmentId: academicContext.departmentId,
          semesterId: academicContext.semesterId,
          isActive: true,
        })
          .select('_id')
          .lean();
        academicContext.divisionIds = divs.map((d) => d._id.toString());
      }

      const isPdf = req.file.mimetype === 'application/pdf';
      const ocrResult = isPdf
        ? await processPdf(req.file.buffer, process.env.GCS_BUCKET_NAME, `upload-${Date.now()}`)
        : await processImage(req.file.buffer);

      const proposal = await generateImportProposal(ocrResult);
      const resolvedEntities = await resolveEntities(proposal, academicContext);

      const session = new ImportSession({
        userId: req.user ? req.user._id : null,
        academicContext,
        sourceFileName: req.file.originalname,
        sourceType: isPdf ? 'PDF' : 'IMAGE',
        status: 'REVIEW_REQUIRED',
        ocrResult,
        geminiProposal: proposal,
        entities: resolvedEntities,
        warnings: proposal.warnings || [],
      });

      await session.save();
      return res.json(session);
    } catch (error) {
      if (error instanceof AppError) {
        return sendError(res, error.statusCode, error.code, error.message, error.details);
      }
      return sendError(res, 500, 'IMPORT_ERROR', error.message || 'Error processing upload');
    }
  }
);

router.get('/csv-template', protect, authorize('ADMIN', 'HOD'), (_req, res) => {
  const template = [
    'day,startPeriod,subjectCode,facultyEmployeeId,roomCode,divisionName,batchName',
    '# Example: Monday,P1,CS501,CSE01,C101,Division A,',
  ].join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="timetable-import-template.csv"');
  return res.status(200).send(template);
});

router.post(
  '/csv',
  protect,
  authorize('ADMIN', 'HOD'),
  csvUpload.single('file'),
  async (req, res) => {
    try {
      let academicContext = req.body.academicContext;
      if (typeof academicContext === 'string') {
        try {
          academicContext = JSON.parse(academicContext);
        } catch {
          return sendError(res, 400, 'INVALID_ACADEMIC_CONTEXT', 'Invalid academic context JSON');
        }
      }
      academicContext = academicContext || {};

      const asFixed = req.body.asFixed === true || req.body.asFixed === 'true';
      const sourceLabel = req.body.sourceLabel || '';

      let rows = Array.isArray(req.body.rows) ? req.body.rows : null;
      if (!rows) {
        const csvText = req.file ? req.file.buffer.toString('utf8') : req.body.csvText;
        if (!csvText) {
          return sendError(res, 400, 'NO_CSV_DATA', 'Please provide a CSV file, csvText, or manual rows.');
        }
        rows = parseCsvText(csvText);
      }

      if (rows.length === 0) {
        return sendError(res, 400, 'EMPTY_IMPORT', 'No timetable rows were provided.');
      }

      if (
        (!Array.isArray(academicContext.divisionIds) || academicContext.divisionIds.length === 0) &&
        academicContext.departmentId &&
        academicContext.semesterId
      ) {
        const divs = await Division.find({
          departmentId: academicContext.departmentId,
          semesterId: academicContext.semesterId,
          isActive: true,
        })
          .select('_id')
          .lean();
        academicContext.divisionIds = divs.map((d) => d._id.toString());
      }

      const schedulerInput = await buildSchedulerInput(academicContext);
      const allPeriods = [...(schedulerInput.configuration?.periods || [])].sort(
        (a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime)
      );

      const [subjects, faculties, resources, divisions] = await Promise.all([
        Subject.find({ isActive: true }).lean(),
        Faculty.find({ isActive: true }).lean(),
        Resource.find({ isActive: true }).lean(),
        Division.find({ isActive: true }).lean(),
      ]);

      const norm = (v) => String(v || '').trim().toLowerCase();
      const rowErrors = [];
      const timetableEntries = [];

      rows.forEach((row, idx) => {
        const rowNum = idx + 1;
        const dayVal = (schedulerInput.configuration?.days || []).find(
          (d) => norm(d) === norm(row.day)
        );
        if (!dayVal) {
          rowErrors.push({ row: rowNum, field: 'day', value: row.day, message: `Unknown working day '${row.day}'` });
          return;
        }

        const periodKey = row.startPeriod || row.startPeriodId || row.period;
        const startIdx = allPeriods.findIndex(
          (p) => norm(p.id) === norm(periodKey) || norm(p.name) === norm(periodKey)
        );
        if (startIdx === -1) {
          rowErrors.push({ row: rowNum, field: 'startPeriod', value: periodKey, message: `Unknown period '${periodKey}'` });
          return;
        }

        const divMatches = row.divisionId
          ? divisions.filter((d) => String(d._id) === String(row.divisionId))
          : row.divisionName
            ? divisions.filter((d) => norm(d.name) === norm(row.divisionName))
            : [];
        if ((row.divisionId || row.divisionName) && divMatches.length > 1) {
          rowErrors.push({ row: rowNum, field: 'divisionName', value: row.divisionName || row.divisionId, message: `Ambiguous division '${row.divisionName || row.divisionId}' matched multiple divisions; use divisionId` });
          return;
        }
        const divVal = divMatches[0] || null;

        const subjKey = row.subjectId || row.subjectCode || row.subject;
        const subjMatches = subjects.filter(
          (s) =>
            (String(s._id) === String(subjKey) || norm(s.code) === norm(subjKey) || norm(s.name) === norm(subjKey)) &&
            (!divVal || String(s.divisionId) === String(divVal._id))
        );
        if (subjMatches.length === 0) {
          rowErrors.push({ row: rowNum, field: 'subjectCode', value: subjKey, message: `Unknown subject '${subjKey}'` });
          return;
        }
        if (subjMatches.length > 1) {
          rowErrors.push({ row: rowNum, field: 'subjectCode', value: subjKey, message: `Ambiguous subject '${subjKey}' matched multiple records; use subjectCode or subjectId` });
          return;
        }
        const subject = subjMatches[0];

        const facKey = row.facultyId || row.facultyEmployeeId || row.faculty;
        const facMatches = faculties.filter(
          (f) => String(f._id) === String(facKey) || norm(f.employeeId) === norm(facKey) || norm(f.name) === norm(facKey)
        );
        if (facMatches.length === 0) {
          rowErrors.push({ row: rowNum, field: 'facultyEmployeeId', value: facKey, message: `Unknown faculty '${facKey}'` });
          return;
        }
        if (facMatches.length > 1) {
          rowErrors.push({ row: rowNum, field: 'facultyEmployeeId', value: facKey, message: `Ambiguous faculty '${facKey}' matched ${facMatches.length} records; use facultyEmployeeId` });
          return;
        }
        const fac = facMatches[0];

        const roomKey = row.resourceId || row.roomCode || row.room;
        const resMatches = resources.filter(
          (r) => String(r._id) === String(roomKey) || norm(r.code) === norm(roomKey) || norm(r.name) === norm(roomKey)
        );
        if (resMatches.length === 0) {
          rowErrors.push({ row: rowNum, field: 'roomCode', value: roomKey, message: `Unknown room '${roomKey}'` });
          return;
        }
        if (resMatches.length > 1) {
          rowErrors.push({ row: rowNum, field: 'roomCode', value: roomKey, message: `Ambiguous room '${roomKey}' matched multiple resources; use roomCode` });
          return;
        }
        const resObj = resMatches[0];

        const usedIds = new Set(timetableEntries.map((e) => String(e.sessionId)));
        const candidateSessions = (schedulerInput.sessions || []).filter(
          (s) =>
            String(s.subjectId) === String(subject._id) &&
            (s.eligibleFacultyIds || []).map(String).includes(String(fac._id)) &&
            (!divVal || String(s.divisionId) === String(divVal._id))
        );
        const teachingSession =
          candidateSessions.find((s) => !usedIds.has(String(s.id))) || candidateSessions[0];

        if (!teachingSession) {
          rowErrors.push({
            row: rowNum,
            field: 'subjectCode',
            value: subjKey,
            message: `No matching TeachingSession for ${subject.code} with faculty ${fac.name}`,
          });
          return;
        }

        const duration = Math.max(1, teachingSession.durationPeriods || 1);
        if (startIdx + duration > allPeriods.length) {
          rowErrors.push({
            row: rowNum,
            field: 'startPeriod',
            value: periodKey,
            message: `Session duration (${duration}) exceeds remaining periods`,
          });
          return;
        }

        const periodIds = allPeriods.slice(startIdx, startIdx + duration).map((p) => p.id);
        timetableEntries.push({
          sessionId: teachingSession.id,
          subjectId: subject._id,
          facultyId: fac._id,
          resourceId: resObj._id,
          divisionId: teachingSession.divisionId,
          batchIds: teachingSession.batchId ? [teachingSession.batchId] : [],
          day: dayVal,
          startPeriodId: allPeriods[startIdx].id,
          periodIds,
        });
      });

      if (rowErrors.length > 0) {
        return res.status(400).json({
          success: false,
          message: `CSV/Manual import has ${rowErrors.length} row error(s)`,
          error: {
            code: 'IMPORT_ROW_ERRORS',
            message: `CSV/Manual import has ${rowErrors.length} row error(s)`,
            details: rowErrors,
          },
          rowErrors,
        });
      }

      const targetStatus = asFixed ? 'EXTERNAL_FIXED' : 'DRAFT';
      try {
        validateTimetableHardened(
          { status: targetStatus, timetable: timetableEntries },
          schedulerInput,
          { allowPartialSessions: asFixed }
        );
      } catch (valErr) {
        return res.status(400).json({
          success: false,
          message: valErr.message || 'IMPORT_REQUIRES_CORRECTION',
          error: { code: valErr.code || 'IMPORT_REQUIRES_CORRECTION', message: valErr.message },
        });
      }

      const newTimetable = new Timetable({
        status: targetStatus,
        isFixed: asFixed,
        sourceLabel: sourceLabel || (asFixed ? 'Imported External Fixed' : 'CSV/Manual Import'),
        version: 1,
        academicContext,
        entries: timetableEntries,
        configurationSnapshot: schedulerInput.configuration,
        constraintSnapshot: schedulerInput.constraints || [],
        createdBy: req.user ? req.user._id : undefined,
        generationMetadata: {
          solverVersion: asFixed ? 'Imported Fixed Occupancy (CSV/Manual)' : 'Imported from CSV/Manual',
          ...(schedulerInput.configurationVersion ? { configurationVersion: schedulerInput.configurationVersion } : {}),
          generationTimestamp: new Date(),
        },
      });
      await newTimetable.save();

      await TimetableAuditLog.create({
        timetableId: newTimetable._id,
        version: newTimetable.version,
        userId: req.user ? req.user._id : null,
        action: 'IMPORT_TIMETABLE',
        oldStatus: null,
        newStatus: targetStatus,
        details: {
          importMode: req.file ? 'CSV_FILE' : Array.isArray(req.body.rows) ? 'MANUAL' : 'CSV_TEXT',
          asFixed,
          entryCount: timetableEntries.length,
        },
      });

      return res.status(201).json(newTimetable);
    } catch (error) {
      return sendError(res, 500, 'CSV_IMPORT_ERROR', error.message || 'Failed to import CSV/manual timetable');
    }
  }
);

router.get('/timetable/:id', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const session = await ImportSession.findById(req.params.id);
    if (!session) return sendError(res, 404, 'NOT_FOUND', 'Session not found');
    return res.json(session);
  } catch {
    return sendError(res, 500, 'FETCH_ERROR', 'Error fetching session');
  }
});

router.post('/timetable/:id/resolve', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { rawText, resolvedId, resolvedValue, type } = req.body;
    const session = await ImportSession.findById(req.params.id);
    if (!session) return sendError(res, 404, 'NOT_FOUND', 'Session not found');

    const entity = session.entities.find((e) => e.rawText === rawText && e.type === type);
    if (!entity) {
      return sendError(res, 404, 'ENTITY_NOT_FOUND', 'Entity not found in import session');
    }

    entity.status = 'RESOLVED';
    if (resolvedId) entity.resolvedId = resolvedId;
    if (resolvedValue !== undefined) entity.resolvedValue = resolvedValue;
    await session.save();
    return res.json(session);
  } catch (error) {
    return sendError(res, 500, 'RESOLVE_ERROR', error.message || 'Error updating resolution');
  }
});

router.post('/timetable/:id/create-draft', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { asFixed = false, sourceLabel } = req.body || {};
    const session = await ImportSession.findById(req.params.id);
    if (!session) return sendError(res, 404, 'NOT_FOUND', 'Session not found');

    if (session.status === 'IMPORTED') {
      return sendError(res, 400, 'ALREADY_IMPORTED', 'This import session has already been converted into a draft');
    }

    const unresolved = session.entities.filter((e) => e.status !== 'RESOLVED');
    if (unresolved.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'All entities must be resolved before import',
        error: {
          code: 'UNRESOLVED_ENTITIES',
          message: 'All entities must be resolved before import',
          details: unresolved,
        },
        unresolved,
      });
    }

    const entityMap = new Map(session.entities.map((e) => [`${e.type}:${e.rawText}`, e]));
    const schedulerInput = await buildSchedulerInput(session.academicContext);

    const allPeriods = [...(schedulerInput.configuration?.periods || [])].sort(
      (a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime)
    );

    const timetableEntries = [];
    const usedSessionIds = new Set();

    for (const entry of session.geminiProposal?.entries || []) {
      const day = entityMap.get(`DAY:${entry.day}`)?.resolvedValue;
      const startPeriodId = entityMap.get(`PERIOD:${entry.startPeriodReference?.text}`)?.resolvedValue;
      const subjectId = entityMap.get(`SUBJECT:${entry.subjectReference?.text}`)?.resolvedId;
      const facultyId = entityMap.get(`FACULTY:${entry.facultyReference?.text}`)?.resolvedId;
      const resourceId = entityMap.get(`RESOURCE:${entry.roomReference?.text}`)?.resolvedId;

      if (!day || !startPeriodId || !subjectId || !facultyId || !resourceId) {
        return sendError(
          res,
          400,
          'INCOMPLETE_ENTRY_MAPPING',
          `Incomplete entity mapping for entry: ${entry.subjectReference?.text || 'Unknown'}`
        );
      }

      const matchingSessions = (schedulerInput.sessions || []).filter((s) => {
        const facList = s.eligibleFacultyIds || s.facultyIds || [];
        return (
          facList.map(String).includes(String(facultyId)) &&
          String(s.subjectId) === String(subjectId)
        );
      });
      const teachingSession =
        matchingSessions.find((s) => !usedSessionIds.has(String(s.id))) || matchingSessions[0];
      if (teachingSession) usedSessionIds.add(String(teachingSession.id));

      if (!teachingSession) {
        return res.status(400).json({
          success: false,
          message: 'Could not resolve existing TeachingSession for ' + entry.subjectReference?.text,
          error: {
            code: 'SESSION_NOT_FOUND',
            message: 'Could not resolve existing TeachingSession for ' + entry.subjectReference?.text,
          },
        });
      }

      const startIdx = allPeriods.findIndex((p) => p.id === startPeriodId);
      if (startIdx === -1) {
        return sendError(res, 400, 'INVALID_PERIOD', `Start period '${startPeriodId}' not found in configuration`);
      }

      const duration = Math.max(1, teachingSession.durationPeriods || 1);
      if (startIdx + duration > allPeriods.length) {
        return sendError(
          res,
          400,
          'EXCEEDS_DAY_BOUNDS',
          `Session '${entry.subjectReference?.text}' (${duration} periods) exceeds available periods starting at '${startPeriodId}'`
        );
      }
      const periodIds = allPeriods.slice(startIdx, startIdx + duration).map((p) => p.id);
      const resolvedDivisionId = teachingSession.divisionId || teachingSession.divisionIds?.[0];

      timetableEntries.push({
        sessionId: teachingSession.id,
        subjectId,
        facultyId,
        resourceId,
        divisionId: resolvedDivisionId,
        batchIds: teachingSession.batchId ? [teachingSession.batchId] : [],
        day,
        startPeriodId,
        periodIds,
      });
    }

    const targetStatus = asFixed ? 'EXTERNAL_FIXED' : 'DRAFT';
    try {
      validateTimetableHardened(
        { status: targetStatus, timetable: timetableEntries },
        schedulerInput,
        { allowPartialSessions: Boolean(asFixed) }
      );
    } catch (valErr) {
      return res.status(400).json({
        success: false,
        message: 'IMPORT_REQUIRES_CORRECTION',
        error: { code: valErr.code || 'IMPORT_REQUIRES_CORRECTION', message: valErr.message },
      });
    }

    const newTimetable = new Timetable({
      status: targetStatus,
      isFixed: Boolean(asFixed),
      ...(sourceLabel ? { sourceLabel } : {}),
      version: 1,
      academicContext: session.academicContext,
      entries: timetableEntries,
      configurationSnapshot: schedulerInput.configuration,
      constraintSnapshot: schedulerInput.constraints || [],
      createdBy: req.user ? req.user._id : undefined,
      generationMetadata: {
        solverVersion: asFixed ? 'Imported Fixed Occupancy (OCR)' : 'Imported from OCR',
        ...(schedulerInput.configurationVersion ? { configurationVersion: schedulerInput.configurationVersion } : {}),
        generationTimestamp: new Date(),
      },
    });

    await newTimetable.save();

    await TimetableAuditLog.create({
      timetableId: newTimetable._id,
      version: newTimetable.version,
      userId: req.user ? req.user._id : null,
      action: 'IMPORT_TIMETABLE',
      oldStatus: null,
      newStatus: targetStatus,
      details: {
        importSessionId: session._id,
        sourceFileName: session.sourceFileName,
        sourceType: session.sourceType,
        asFixed: Boolean(asFixed),
      },
    });

    session.status = 'IMPORTED';
    session.createdTimetableId = newTimetable._id;
    await session.save();

    return res.json(newTimetable);
  } catch (error) {
    return sendError(res, 500, 'IMPORT_DRAFT_ERROR', error.message || 'Error creating draft from import');
  }
});

module.exports = router;
