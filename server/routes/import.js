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
const { processImage, processPdf } = require('../services/visionOcrService');
const { generateImportProposal } = require('../services/timetableImportGeminiService');
const { resolveEntities } = require('../services/entityResolutionService');
const { validateTimetableHardened, timeToMinutes } = require('../services/timetableValidator');
const { buildSchedulerInput } = require('../services/schedulerService');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('image/') || file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type'), false);
    }
  },
});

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

      // If divisionIds is empty and departmentId/semesterId are specified, auto-resolve divisions in that scope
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

router.get('/timetable/:id', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const session = await ImportSession.findById(req.params.id);
    if (!session) return sendError(res, 404, 'NOT_FOUND', 'Session not found');
    return res.json(session);
  } catch (error) {
    return sendError(res, 500, 'FETCH_ERROR', 'Error fetching session');
  }
});

// Update entity resolution manually (Admin/HOD review)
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
    const session = await ImportSession.findById(req.params.id);
    if (!session) return sendError(res, 404, 'NOT_FOUND', 'Session not found');

    if (session.status === 'IMPORTED') {
      return sendError(res, 400, 'ALREADY_IMPORTED', 'This import session has already been converted into a draft');
    }

    // Never skip review UI: all entities must be RESOLVED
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

      // Support real schedulerInput shape (eligibleFacultyIds & divisionId) plus legacy mock shape
      const teachingSession = (schedulerInput.sessions || []).find((s) => {
        const facList = s.eligibleFacultyIds || s.facultyIds || [];
        return (
          facList.map(String).includes(String(facultyId)) &&
          String(s.subjectId) === String(subjectId)
        );
      });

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

    try {
      validateTimetableHardened({ status: 'DRAFT', timetable: timetableEntries }, schedulerInput);
    } catch (valErr) {
      return res.status(400).json({
        success: false,
        message: 'IMPORT_REQUIRES_CORRECTION',
        error: { code: valErr.code || 'IMPORT_REQUIRES_CORRECTION', message: valErr.message },
      });
    }

    const newTimetable = new Timetable({
      status: 'DRAFT',
      version: 1,
      academicContext: session.academicContext,
      entries: timetableEntries,
      configurationSnapshot: schedulerInput.configuration,
      constraintSnapshot: schedulerInput.constraints || [],
      createdBy: req.user ? req.user._id : undefined,
      generationMetadata: {
        solverVersion: 'Imported from OCR',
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
      newStatus: 'DRAFT',
      details: {
        importSessionId: session._id,
        sourceFileName: session.sourceFileName,
        sourceType: session.sourceType,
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
