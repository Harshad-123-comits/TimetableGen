const express = require('express');
const router = express.Router();
const multer = require('multer');
const { protect, authorize } = require('../middleware/authMiddleware');
const { expensiveLimiter } = require('../middleware/rateLimitMiddleware');
const ImportSession = require('../models/ImportSession');
const Timetable = require('../models/Timetable');
const TimetableAuditLog = require('../models/TimetableAuditLog');
const { processImage, processPdf } = require('../services/visionOcrService');
const { generateImportProposal } = require('../services/timetableImportGeminiService');
const { resolveEntities } = require('../services/entityResolutionService');
const { validateTimetableHardened } = require('../services/timetableValidator');
const { buildSchedulerInput } = require('../services/schedulerService');

// Setup multer for memory storage
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/') || file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type'), false);
    }
  }
});

router.post('/timetable', protect, expensiveLimiter, authorize('ADMIN', 'HOD'), upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'No file uploaded' });

    let academicContext;
    try {
      academicContext = JSON.parse(req.body.academicContext || '{}');
    } catch (e) {
      return res.status(400).json({ message: 'Invalid academic context' });
    }

    const isPdf = req.file.mimetype === 'application/pdf';
    let ocrResult;
    
    if (isPdf) {
      ocrResult = await processPdf(req.file.buffer, process.env.GCS_BUCKET_NAME, `upload-${Date.now()}`);
    } else {
      ocrResult = await processImage(req.file.buffer);
    }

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
      warnings: proposal.warnings || []
    });

    await session.save();
    res.json(session);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Error processing upload', error: error.message });
  }
});

router.get('/timetable/:id', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const session = await ImportSession.findById(req.params.id);
    if (!session) return res.status(404).json({ message: 'Session not found' });
    res.json(session);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching session' });
  }
});

// Update entity resolution manually (Admin review)
router.post('/timetable/:id/resolve', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { rawText, resolvedId, resolvedValue, type } = req.body;
    const session = await ImportSession.findById(req.params.id);
    if (!session) return res.status(404).json({ message: 'Session not found' });

    const entity = session.entities.find(e => e.rawText === rawText && e.type === type);
    if (entity) {
      entity.status = 'RESOLVED';
      if (resolvedId) entity.resolvedId = resolvedId;
      if (resolvedValue) entity.resolvedValue = resolvedValue;
      await session.save();
    }
    res.json(session);
  } catch (error) {
    res.status(500).json({ message: 'Error updating resolution' });
  }
});

router.post('/timetable/:id/create-draft', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const session = await ImportSession.findById(req.params.id);
    if (!session) return res.status(404).json({ message: 'Session not found' });

    // Validate all required entities are resolved
    const unresolved = session.entities.filter(e => e.status !== 'RESOLVED');
    if (unresolved.length > 0) {
      return res.status(400).json({ message: 'All entities must be resolved before import', unresolved });
    }

    // Construct timetable entries mapping
    const entityMap = new Map(session.entities.map(e => [`${e.type}:${e.rawText}`, e]));

    // We must find the correct TeachingSession for each entry!
    const schedulerInput = await buildSchedulerInput(session.academicContext);
    const timetableEntries = [];
    
    // Naive session mapping (in a real system, you'd try to match based on subject + faculty + division)
    for (const entry of session.geminiProposal.entries) {
      const day = entityMap.get(`DAY:${entry.day}`)?.resolvedValue;
      const startPeriodId = entityMap.get(`PERIOD:${entry.startPeriodReference?.text}`)?.resolvedValue;
      const subjectId = entityMap.get(`SUBJECT:${entry.subjectReference?.text}`)?.resolvedId;
      const facultyId = entityMap.get(`FACULTY:${entry.facultyReference?.text}`)?.resolvedId;
      const resourceId = entityMap.get(`RESOURCE:${entry.roomReference?.text}`)?.resolvedId;

      // Find matching TeachingSession from schedulerInput
      const teachingSession = schedulerInput.sessions.find(s => 
        s.facultyIds.includes(facultyId?.toString()) &&
        s.subjectId === subjectId?.toString()
      );

      if (!teachingSession) {
         return res.status(400).json({ message: 'Could not resolve existing TeachingSession for ' + entry.subjectReference?.text });
      }

      // Infer periodIds based on duration (assuming duration 1 for now if not clear)
      timetableEntries.push({
        sessionId: teachingSession.id,
        subjectId: subjectId,
        facultyId: facultyId,
        resourceId: resourceId || null,
        divisionId: teachingSession.divisionIds[0], // simplified
        day: day,
        startPeriodId: startPeriodId,
        periodIds: [startPeriodId] // simplified
      });
    }

    // Run hardened validation
    try {
      validateTimetableHardened({ status: 'DRAFT', timetable: timetableEntries }, schedulerInput);
    } catch (valErr) {
      return res.status(400).json({ message: 'IMPORT_REQUIRES_CORRECTION', error: valErr.message });
    }

    // Create Timetable Draft
    const newTimetable = new Timetable({
      status: 'DRAFT',
      version: 1,
      academicContext: session.academicContext,
      entries: timetableEntries,
      createdBy: req.user ? req.user._id : undefined,
      generationMetadata: {
        solverVersion: 'Imported from OCR',
        generationTimestamp: new Date()
      }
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
        sourceType: session.sourceType
      }
    });

    session.status = 'IMPORTED';
    session.createdTimetableId = newTimetable._id;
    await session.save();

    res.json(newTimetable);
  } catch (error) {
    res.status(500).json({ message: 'Error creating draft from import', error: error.message });
  }
});

module.exports = router;
