const express = require('express');
const router = express.Router();
const { buildSchedulerInput } = require('../services/schedulerService');
const { runSolverChildProcess } = require('../services/solverRunner');
const { runPrecheck, getContextSummary } = require('../services/precheckService');
const { isSolverSupported } = require('../services/constraintRegistry');
const geminiConstraintService = require('../services/geminiConstraintService');
const constraintConflictAnalyzer = require('../services/constraintConflictAnalyzer');
const solverQueue = require('../services/solverQueue');
const Timetable = require('../models/Timetable');
const ImpactReport = require('../models/ImpactReport');
const TimetableAuditLog = require('../models/TimetableAuditLog');
const { computeImpactReport, applyImpactReport } = require('../services/impactService');
const Constraint = require('../models/Constraint');
const { Subject } = require('../models/Subject');
const { Faculty } = require('../models/Faculty');
const Resource = require('../models/Resource');
const notificationService = require('../services/notificationService');
const { resolveUserDepartmentIds } = require('../utils/departmentScope');
const { protect, authorize } = require('../middleware/authMiddleware');
const { expensiveLimiter } = require('../middleware/rateLimitMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const {
  validateMoveSchema,
  moveSessionSchema,
  rejectTimetableSchema,
} = require('../utils/schemas');

const { validateTimetableHardened, timeToMinutes } = require('../services/timetableValidator');

function validateTimetable(timetableJson, schedulerInput) {
  validateTimetableHardened(timetableJson, schedulerInput);
}

async function executeSolverAndPersist(academicContext, userId, job = null) {
  const schedulerInput = await buildSchedulerInput(academicContext);
  if (schedulerInput.sessions.length === 0) {
    const err = new Error('No sessions to schedule');
    err.statusCode = 400;
    err.diagnostics = [];
    throw err;
  }

  if (job) job.progress = 40;

  const result = await runSolverChildProcess(schedulerInput, job);

  if (job) job.progress = 80;

  try {
    validateTimetable(result, schedulerInput);
  } catch (valErr) {
    const e = new Error(valErr.message);
    e.statusCode = 500;
    e.diagnostics = [{ code: 'VALIDATION_FAILED', message: valErr.message }];
    throw e;
  }

  const conflictAnalysis = constraintConflictAnalyzer.analyze(
    (schedulerInput.constraints || []).map((c) => ({ ...c, enabled: true }))
  );
  if (conflictAnalysis.hasConflicts) {
    result.diagnostics = result.diagnostics || [];
    for (const msg of conflictAnalysis.conflicts) {
      result.diagnostics.push({ code: 'CONSTRAINT_CONFLICT', message: msg });
    }
  }

  if (result.status === 'OPTIMAL' || result.status === 'FEASIBLE') {
    const timetable = new Timetable({
      status: result.status,
      academicContext: {
        academicYearId: academicContext.academicYearId,
        semesterId: academicContext.semesterId,
        departmentId: academicContext.departmentId,
        divisionIds: academicContext.divisionIds || [],
      },
      entries: result.timetable,
      qualityScore: result.statistics?.objectiveValue,
      solverStatistics: result.statistics,
      diagnostics: result.diagnostics || [],
      configurationSnapshot: schedulerInput.configuration,
      constraintSnapshot: schedulerInput.constraints || [],
      generationMetadata: {
        solverVersion: 'OR-Tools CP-SAT 9.10',
        ...(schedulerInput.configurationVersion ? { configurationVersion: schedulerInput.configurationVersion } : {}),
        generationTimestamp: new Date(),
      },
      createdBy: userId || undefined,
    });
    await timetable.save();
    result.timetableId = timetable._id;
    result.version = timetable.version;

    await TimetableAuditLog.create({
      timetableId: timetable._id,
      version: timetable.version,
      userId: userId || null,
      action: 'GENERATED',
      oldStatus: null,
      newStatus: result.status,
    });
  }

  return result;
}

function validateGenerateBody(academicContext, res) {
  if (!academicContext || !academicContext.semesterId || !Array.isArray(academicContext.divisionIds) || academicContext.divisionIds.length === 0) {
    res.status(400).json({
      success: false,
      status: 'ERROR',
      message: 'Invalid academic context',
      error: {
        code: 'INVALID_ACADEMIC_CONTEXT',
        message: 'Missing semesterId or divisionIds',
      },
      diagnostics: [{ code: 'INVALID_ACADEMIC_CONTEXT', message: 'Missing semesterId or divisionIds' }],
    });
    return false;
  }
  return true;
}

router.post('/precheck', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const report = await runPrecheck(req.body || {});
    return res.json(report);
  } catch (err) {
    return res.status(500).json({ message: 'Precheck failed', error: err.message });
  }
});

router.post('/context-summary', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const summary = await getContextSummary(req.body || {});
    return res.json(summary);
  } catch (err) {
    return res.status(500).json({ message: 'Failed to load context summary', error: err.message });
  }
});

router.post('/generate', protect, expensiveLimiter, authorize('ADMIN', 'HOD'), async (req, res) => {
  const academicContext = req.body;
  if (!validateGenerateBody(academicContext, res)) return;

  try {
    const result = await solverQueue.runQueued((job) =>
      executeSolverAndPersist(academicContext, req.user?._id, job)
    );
    return res.json(result);
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      status: 'ERROR',
      message: err.message,
      diagnostics: err.diagnostics || [{ code: 'SCHEDULER_RUNTIME_ERROR', message: err.message }],
    });
  }
});

// Async job endpoints for non-blocking generation with progress & cancellation
router.post('/jobs', protect, expensiveLimiter, authorize('ADMIN', 'HOD'), async (req, res) => {
  const academicContext = req.body;
  if (!validateGenerateBody(academicContext, res)) return;

  try {
    const job = solverQueue.enqueueJob(
      (j) => executeSolverAndPersist(academicContext, req.user?._id, j),
      req.user?._id
    );
    return res.status(202).json({
      jobId: job.id,
      status: job.status,
      progress: job.progress,
    });
  } catch (err) {
    return res.status(err.statusCode || 503).json({
      success: false,
      error: { code: 'SOLVER_QUEUE_FULL', message: err.message },
    });
  }
});

router.get('/jobs/:id', protect, (req, res) => {
  const job = solverQueue.getJob(req.params.id);
  if (!job) {
    return res.status(404).json({
      success: false,
      error: { code: 'JOB_NOT_FOUND', message: 'Solver job not found' },
    });
  }
  return res.json({
    jobId: job.id,
    status: job.status,
    progress: job.progress,
    result: job.result,
    error: job.error,
    diagnostics: job.diagnostics,
  });
});

router.post('/jobs/:id/cancel', protect, authorize('ADMIN', 'HOD'), (req, res) => {
  const job = solverQueue.cancelJob(req.params.id);
  if (!job) {
    return res.status(404).json({
      success: false,
      error: { code: 'JOB_NOT_FOUND', message: 'Solver job not found' },
    });
  }
  return res.json({ jobId: job.id, status: job.status });
});

async function assertHodDepartmentScope(req, timetable) {
  if (!req.user || req.user.role !== 'HOD') return true;
  if (!req.user.department) return true;
  const deptIds = await resolveUserDepartmentIds(req.user.department);
  const ttDeptId = timetable?.academicContext?.departmentId?._id || timetable?.academicContext?.departmentId;
  if (!ttDeptId) return false;
  return deptIds.some((id) => String(id) === String(ttDeptId));
}

router.get('/my-timetable', protect, async (req, res) => {
  try {
    const facultyId = req.user?.facultyId;
    if (!facultyId) {
      return res.json({ faculty: null, timetables: [], entries: [], configurationSnapshot: null });
    }

    const [faculty, timetables] = await Promise.all([
      Faculty.findById(facultyId).populate('departmentId', 'name code').lean(),
      Timetable.find({ status: 'PUBLISHED', 'entries.facultyId': facultyId })
        .sort({ publishedAt: -1, updatedAt: -1 })
        .populate('academicContext.departmentId', 'name code')
        .populate('academicContext.semesterId', 'name')
        .populate('academicContext.divisionIds', 'name')
        .lean(),
    ]);

    const fIdStr = String(facultyId);
    const entries = [];
    for (const tt of timetables) {
      for (const e of tt.entries || []) {
        if (String(e.facultyId) === fIdStr) {
          entries.push({ ...e, timetableId: tt._id });
        }
      }
    }

    return res.json({
      faculty,
      timetables: timetables.map((tt) => ({ _id: tt._id, version: tt.version, academicContext: tt.academicContext })),
      primaryTimetableId: timetables[0]?._id || null,
      entries,
      configurationSnapshot: timetables[0]?.configurationSnapshot || null,
    });
  } catch (err) {
    return res.status(500).json({ message: 'Failed to load my timetable', error: err.message });
  }
});

router.get('/timetables', protect, async (req, res) => {
  try {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.department) filter['academicContext.departmentId'] = req.query.department;
    if (req.query.semester) filter['academicContext.semesterId'] = req.query.semester;

    if (req.user && req.user.role === 'HOD' && req.query.status === 'APPROVAL_REQUESTED' && req.user.department) {
      const deptIds = await resolveUserDepartmentIds(req.user.department);
      filter['academicContext.departmentId'] = { $in: deptIds };
    }

    if (req.user && req.user.role === 'FACULTY') {
      filter.status = 'PUBLISHED';
      if (req.user.facultyId) {
        filter['entries.facultyId'] = req.user.facultyId;
      } else {
        return res.json(req.query.page || req.query.limit ? { items: [], total: 0, page: 1, limit: 20, totalPages: 0 } : []);
      }
    }

    const filterEntriesIfFaculty = (list) => {
      if (req.user && req.user.role === 'FACULTY' && req.user.facultyId) {
        const fId = req.user.facultyId.toString();
        return list.map((tt) => ({
          ...tt,
          entries: (tt.entries || []).filter((e) => e.facultyId && e.facultyId.toString() === fId),
        }));
      }
      return list;
    };

    if (req.query.page || req.query.limit) {
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
      const [total, rawItems] = await Promise.all([
        Timetable.countDocuments(filter),
        Timetable.find(filter)
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .populate('academicContext.departmentId', 'name code')
          .populate('academicContext.semesterId', 'name')
          .populate('academicContext.divisionIds', 'name')
          .lean(),
      ]);
      return res.json({
        items: filterEntriesIfFaculty(rawItems),
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      });
    }

    const timetables = await Timetable.find(filter)
      .sort({ createdAt: -1 })
      .populate('academicContext.departmentId', 'name code')
      .populate('academicContext.semesterId', 'name')
      .populate('academicContext.divisionIds', 'name')
      .lean();
    res.json(filterEntriesIfFaculty(timetables));
  } catch (error) {
    res.status(500).json({ message: 'Error fetching timetables', error: error.message });
  }
});

router.get('/timetables/:id', protect, async (req, res) => {
  try {
    const timetable = await Timetable.findById(req.params.id).lean();
    if (!timetable) return res.status(404).json({ message: 'Not found' });
    if (req.user && req.user.role === 'FACULTY') {
      if (timetable.status !== 'PUBLISHED') {
        return res.status(403).json({
          success: false,
          error: { code: 'FORBIDDEN', message: 'Faculty can only view published timetables' },
        });
      }
      if (!req.user.facultyId) {
        return res.status(403).json({
          success: false,
          error: { code: 'FORBIDDEN', message: 'Faculty profile not linked' },
        });
      }
      const fId = req.user.facultyId.toString();
      timetable.entries = (timetable.entries || []).filter(
        (e) => e.facultyId && e.facultyId.toString() === fId
      );
    }
    res.json(timetable);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching timetable', error: error.message });
  }
});

router.post('/validate-move', protect, authorize('ADMIN', 'HOD'), validate(validateMoveSchema), async (req, res) => {
  try {
    const { timetableId, sessionId, targetDay, targetStartPeriodId } = req.body;
    
    const timetable = await Timetable.findById(timetableId).lean();
    if (!timetable) return res.status(404).json({ isValid: false, diagnostics: [{ code: 'TIMETABLE_NOT_FOUND', message: 'Timetable not found' }] });

    const schedulerInput = await buildSchedulerInput(timetable.academicContext, {
      configurationSnapshot: timetable.configurationSnapshot,
      excludeTimetableId: timetable._id,
    });
    const session = schedulerInput.sessions.find(s => s.id === sessionId);
    if (!session) return res.status(400).json({ isValid: false, diagnostics: [{ code: 'SESSION_NOT_FOUND', message: 'Session not found in context' }] });

    // Determine target periods based on duration
    const allPeriods = [...schedulerInput.configuration.periods].sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
    const startIdx = allPeriods.findIndex(p => p.id === targetStartPeriodId);
    if (startIdx === -1) return res.status(400).json({ isValid: false, diagnostics: [{ code: 'INVALID_PERIOD', message: 'Target period not found' }] });

    if (startIdx + session.durationPeriods > allPeriods.length) {
      return res.json({ isValid: false, diagnostics: [{ code: 'EXCEEDS_DAY_BOUNDS', message: 'Session duration exceeds available periods in the day.' }] });
    }

    const targetPeriodIds = allPeriods.slice(startIdx, startIdx + session.durationPeriods).map(p => p.id);

    // Apply move to a deep clone so lean timetable is never mutated (JSON clone preserves ObjectId hex strings)
    const tempTimetable = JSON.parse(JSON.stringify(timetable));
    const entryIdx = tempTimetable.entries.findIndex(e => e.sessionId.toString() === sessionId);
    if (entryIdx === -1) return res.status(400).json({ isValid: false, diagnostics: [{ code: 'SESSION_NOT_IN_TIMETABLE', message: 'Session not in timetable' }] });

    tempTimetable.entries[entryIdx] = {
      ...tempTimetable.entries[entryIdx],
      day: targetDay,
      startPeriodId: targetStartPeriodId,
      periodIds: targetPeriodIds
    };

    try {
      validateTimetableHardened({ status: tempTimetable.status, timetable: tempTimetable.entries }, schedulerInput);
      res.json({ isValid: true, diagnostics: [], preview: { day: targetDay, periodIds: targetPeriodIds } });
    } catch (valErr) {
      res.json({ isValid: false, diagnostics: [{ code: valErr.code || 'VALIDATION_ERROR', message: valErr.message }] });
    }
  } catch (error) {
    res.status(500).json({ isValid: false, diagnostics: [{ code: 'SERVER_ERROR', message: error.message }] });
  }
});

// Note: move endpoint requires ADMIN/HOD auth and uses atomic optimistic locking on version
router.put('/timetables/:id/move', protect, authorize('ADMIN', 'HOD'), validate(moveSessionSchema), async (req, res) => {
  try {
    const { sessionId, targetDay, targetStartPeriodId, expectedVersion } = req.body;

    const timetable = await Timetable.findById(req.params.id).lean();
    if (!timetable) return res.status(404).json({ message: 'Timetable not found' });

    if (timetable.status === 'PUBLISHED') {
      return res.status(403).json({ message: 'PUBLISHED_TIMETABLE_READ_ONLY' });
    }
    if (timetable.isFixed || timetable.status === 'EXTERNAL_FIXED') {
      return res.status(403).json({ message: 'FIXED_TIMETABLE_READ_ONLY' });
    }

    // Concurrency check
    if (expectedVersion !== undefined && timetable.version !== expectedVersion) {
      return res.status(409).json({
        success: false,
        message: 'TIMETABLE_CHANGED',
        error: { code: 'TIMETABLE_CHANGED', message: 'Timetable was modified by another user. Please reload.' },
        currentVersion: timetable.version,
      });
    }

    const schedulerInput = await buildSchedulerInput(timetable.academicContext, {
      configurationSnapshot: timetable.configurationSnapshot,
      excludeTimetableId: timetable._id,
    });
    const session = schedulerInput.sessions.find(s => s.id === sessionId);
    if (!session) return res.status(400).json({ message: 'Session not found' });

    const allPeriods = [...schedulerInput.configuration.periods].sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
    const startIdx = allPeriods.findIndex(p => p.id === targetStartPeriodId);
    if (startIdx === -1 || startIdx + session.durationPeriods > allPeriods.length) {
      return res.status(400).json({ message: 'Invalid target period' });
    }

    const targetPeriodIds = allPeriods.slice(startIdx, startIdx + session.durationPeriods).map(p => p.id);

    const updatedEntries = JSON.parse(JSON.stringify(timetable.entries || []));
    const entryIdx = updatedEntries.findIndex(e => e.sessionId.toString() === sessionId);
    if (entryIdx === -1) return res.status(400).json({ message: 'Session not in timetable' });

    const oldEntry = JSON.parse(JSON.stringify(updatedEntries[entryIdx]));
    updatedEntries[entryIdx].day = targetDay;
    updatedEntries[entryIdx].startPeriodId = targetStartPeriodId;
    updatedEntries[entryIdx].periodIds = targetPeriodIds;

    try {
      validateTimetableHardened({ status: timetable.status, timetable: updatedEntries }, schedulerInput);
    } catch (valErr) {
      return res.status(400).json({ message: 'Move is invalid', error: valErr.message });
    }

    const oldStatus = timetable.status;
    const newStatus = ['GENERATED', 'OPTIMAL', 'FEASIBLE', 'VALIDATED', 'APPROVAL_REQUESTED', 'APPROVED', 'REJECTED'].includes(timetable.status)
      ? 'DRAFT'
      : timetable.status;

    const currentVersion = timetable.version !== undefined ? timetable.version : 1;
    const updated = await Timetable.findOneAndUpdate(
      { _id: timetable._id, version: currentVersion, status: { $ne: 'PUBLISHED' } },
      {
        $set: { entries: updatedEntries, status: newStatus },
        $inc: { version: 1 },
      },
      { returnDocument: 'after' }
    );

    if (!updated) {
      return res.status(409).json({
        success: false,
        message: 'TIMETABLE_CHANGED',
        error: { code: 'TIMETABLE_CHANGED', message: 'Timetable was modified concurrently. Please reload.' },
      });
    }

    await TimetableAuditLog.create({
      timetableId: updated._id,
      version: updated.version,
      userId: req.user ? req.user._id : null,
      action: 'MOVE_SESSION',
      oldStatus: oldStatus,
      newStatus: updated.status,
      sessionId: sessionId,
      details: {
        oldDay: oldEntry.day,
        oldPeriodIds: oldEntry.periodIds,
        newDay: targetDay,
        newPeriodIds: targetPeriodIds
      }
    });

    res.json(updated);
  } catch (error) {
    res.status(500).json({ message: 'Error updating timetable', error: error.message });
  }
});

router.patch('/timetables/:id/lock', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { sessionId, locked, expectedVersion } = req.body || {};
    if (!sessionId || typeof locked !== 'boolean') {
      return res.status(400).json({ message: 'sessionId and boolean locked are required' });
    }
    const timetable = await Timetable.findById(req.params.id).lean();
    if (!timetable) return res.status(404).json({ message: 'Timetable not found' });
    if (timetable.status === 'PUBLISHED') return res.status(403).json({ message: 'PUBLISHED_TIMETABLE_READ_ONLY' });
    if (timetable.isFixed || timetable.status === 'EXTERNAL_FIXED') {
      return res.status(403).json({ message: 'FIXED_TIMETABLE_READ_ONLY' });
    }
    if (expectedVersion !== undefined && timetable.version !== expectedVersion) {
      return res.status(409).json({ message: 'TIMETABLE_CHANGED', currentVersion: timetable.version });
    }

    const entries = JSON.parse(JSON.stringify(timetable.entries || []));
    const idx = entries.findIndex((e) => String(e.sessionId) === String(sessionId));
    if (idx === -1) return res.status(404).json({ message: 'Session not found in timetable' });

    entries[idx].locked = locked;
    const currentVersion = timetable.version !== undefined ? timetable.version : 1;
    const updated = await Timetable.findOneAndUpdate(
      { _id: timetable._id, version: currentVersion },
      { $set: { entries }, $inc: { version: 1 } },
      { returnDocument: 'after' }
    );
    if (!updated) return res.status(409).json({ message: 'TIMETABLE_CHANGED' });

    await TimetableAuditLog.create({
      timetableId: updated._id,
      version: updated.version,
      userId: req.user ? req.user._id : null,
      action: locked ? 'LOCK_SESSION' : 'UNLOCK_SESSION',
      oldStatus: timetable.status,
      newStatus: updated.status,
      sessionId,
      details: { locked },
    });

    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ message: 'Error toggling lock', error: err.message });
  }
});

router.post('/timetables/:id/resolve-unlocked', protect, expensiveLimiter, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { expectedVersion } = req.body || {};
    const timetable = await Timetable.findById(req.params.id).lean();
    if (!timetable) return res.status(404).json({ message: 'Timetable not found' });
    if (timetable.status === 'PUBLISHED') return res.status(403).json({ message: 'PUBLISHED_TIMETABLE_READ_ONLY' });
    if (timetable.isFixed || timetable.status === 'EXTERNAL_FIXED') {
      return res.status(403).json({ message: 'FIXED_TIMETABLE_READ_ONLY' });
    }
    if (expectedVersion !== undefined && timetable.version !== expectedVersion) {
      return res.status(409).json({ message: 'TIMETABLE_CHANGED', currentVersion: timetable.version });
    }

    const lockedEntries = (timetable.entries || []).filter((e) => e.locked);
    const lockedSessionIds = new Set(lockedEntries.map((e) => String(e.sessionId)));

    const lockedAssignments = lockedEntries.map((e) => ({
      sessionId: String(e.sessionId),
      facultyId: String(e.facultyId),
      resourceId: String(e.resourceId),
      day: e.day,
      periodIds: e.periodIds || [e.startPeriodId],
    }));

    const previousAssignments = (timetable.entries || []).map((e) => ({
      sessionId: String(e.sessionId),
      facultyId: String(e.facultyId),
      resourceId: String(e.resourceId),
      day: e.day,
      startPeriodId: e.startPeriodId,
    }));

    const schedulerInput = await buildSchedulerInput(timetable.academicContext, {
      configurationSnapshot: timetable.configurationSnapshot,
      excludeTimetableId: timetable._id,
      lockedAssignments,
      previousAssignments,
      minimizeChanges: true,
    });

    const result = await solverQueue.runQueued((job) => runSolverChildProcess(schedulerInput, job));
    if (result.status !== 'OPTIMAL' && result.status !== 'FEASIBLE') {
      return res.status(400).json({
        status: result.status,
        message: 'Could not re-solve unlocked sessions with current locks',
        diagnostics: result.diagnostics || [],
      });
    }

    validateTimetable(result, schedulerInput);
    const enrichedEntries = (result.timetable || []).map((entry) => ({
      ...entry,
      locked: lockedSessionIds.has(String(entry.sessionId)),
    }));

    const currentVersion = timetable.version !== undefined ? timetable.version : 1;
    const updated = await Timetable.findOneAndUpdate(
      { _id: timetable._id, version: currentVersion },
      {
        $set: {
          entries: enrichedEntries,
          qualityScore: result.statistics?.objectiveValue,
          solverStatistics: result.statistics,
        },
        $inc: { version: 1 },
      },
      { returnDocument: 'after' }
    );
    if (!updated) return res.status(409).json({ message: 'TIMETABLE_CHANGED' });

    await TimetableAuditLog.create({
      timetableId: updated._id,
      version: updated.version,
      userId: req.user ? req.user._id : null,
      action: 'RESOLVE_UNLOCKED',
      oldStatus: timetable.status,
      newStatus: updated.status,
      details: { lockedCount: lockedEntries.length },
    });

    return res.json(updated);
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      message: err.message || 'Error re-solving unlocked sessions',
      diagnostics: err.diagnostics || [],
    });
  }
});

router.post('/timetables/:id/ai-edit-preview', protect, expensiveLimiter, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { naturalLanguage } = req.body || {};
    if (!naturalLanguage || !String(naturalLanguage).trim()) {
      return res.status(400).json({ message: 'naturalLanguage request is required' });
    }

    const timetable = await Timetable.findById(req.params.id).lean();
    if (!timetable) return res.status(404).json({ message: 'Timetable not found' });
    if (timetable.status === 'PUBLISHED') return res.status(403).json({ message: 'PUBLISHED_TIMETABLE_READ_ONLY' });

    const parsed = await geminiConstraintService.parseConstraint(naturalLanguage);
    if (parsed.status !== 'PROPOSAL' || !parsed.constraint) {
      return res.json({
        parseResult: parsed,
        supportedBySolver: false,
        diff: [],
        previewEntries: [],
      });
    }

    const proposal = parsed.constraint;
    const supportedBySolver = isSolverSupported(proposal.code, proposal.type || 'SOFT');
    if (!supportedBySolver) {
      return res.json({
        parseResult: parsed,
        proposal,
        supportedBySolver: false,
        diff: [],
        previewEntries: [],
        diagnostics: [{ code: 'UNSUPPORTED_CONSTRAINT', message: `Rule ${proposal.code} is not supported by solver.` }],
      });
    }

    const lockedEntries = (timetable.entries || []).filter((e) => e.locked);
    const lockedSessionIds = new Set(lockedEntries.map((e) => String(e.sessionId)));
    const lockedAssignments = lockedEntries.map((e) => ({
      sessionId: String(e.sessionId),
      facultyId: String(e.facultyId),
      resourceId: String(e.resourceId),
      day: e.day,
      periodIds: e.periodIds || [e.startPeriodId],
    }));
    const previousAssignments = (timetable.entries || []).map((e) => ({
      sessionId: String(e.sessionId),
      facultyId: String(e.facultyId),
      resourceId: String(e.resourceId),
      day: e.day,
      startPeriodId: e.startPeriodId,
    }));

    const schedulerInput = await buildSchedulerInput(timetable.academicContext, {
      configurationSnapshot: timetable.configurationSnapshot,
      excludeTimetableId: timetable._id,
      lockedAssignments,
      previousAssignments,
      minimizeChanges: true,
      extraConstraints: [proposal],
    });

    const result = await solverQueue.runQueued((job) => runSolverChildProcess(schedulerInput, job));
    if (result.status !== 'OPTIMAL' && result.status !== 'FEASIBLE') {
      return res.json({
        parseResult: parsed,
        proposal,
        supportedBySolver: true,
        status: result.status,
        diagnostics: result.diagnostics || [],
        diff: [],
        previewEntries: [],
      });
    }

    validateTimetable(result, schedulerInput);
    const previewEntries = (result.timetable || []).map((entry) => ({
      ...entry,
      locked: lockedSessionIds.has(String(entry.sessionId)),
    }));

    const subjectIds = Array.from(new Set(previewEntries.map((e) => String(e.subjectId)).filter(Boolean)));
    const subjects = await Subject.find({ _id: { $in: subjectIds } }).select('name code').lean();
    const subNameById = new Map(subjects.map((s) => [String(s._id), `${s.name} (${s.code})`]));

    const beforeMap = new Map((timetable.entries || []).map((e) => [String(e.sessionId), e]));
    const diff = [];
    for (const after of previewEntries) {
      const sid = String(after.sessionId);
      const before = beforeMap.get(sid);
      if (!before) continue;
      const changed =
        before.day !== after.day ||
        before.startPeriodId !== after.startPeriodId ||
        String(before.resourceId) !== String(after.resourceId);
      if (changed) {
        diff.push({
          sessionId: sid,
          subjectName: subNameById.get(String(after.subjectId)) || sid,
          before: `${before.day} ${before.startPeriodId}`,
          after: `${after.day} ${after.startPeriodId}`,
        });
      }
    }

    return res.json({
      parseResult: parsed,
      proposal,
      supportedBySolver: true,
      status: result.status,
      diff,
      previewEntries,
      diagnostics: result.diagnostics || [],
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ message: err.message || 'AI edit preview failed' });
  }
});

router.post('/timetables/:id/ai-edit-apply', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { previewEntries, expectedVersion, proposal, saveRule = false } = req.body || {};
    if (!Array.isArray(previewEntries) || previewEntries.length === 0) {
      return res.status(400).json({ message: 'previewEntries array is required' });
    }

    const timetable = await Timetable.findById(req.params.id).lean();
    if (!timetable) return res.status(404).json({ message: 'Timetable not found' });
    if (timetable.status === 'PUBLISHED') return res.status(403).json({ message: 'PUBLISHED_TIMETABLE_READ_ONLY' });
    if (expectedVersion !== undefined && timetable.version !== expectedVersion) {
      return res.status(409).json({ message: 'TIMETABLE_CHANGED', currentVersion: timetable.version });
    }

    const schedulerInput = await buildSchedulerInput(timetable.academicContext, {
      configurationSnapshot: timetable.configurationSnapshot,
      excludeTimetableId: timetable._id,
    });
    validateTimetableHardened({ status: timetable.status, timetable: previewEntries }, schedulerInput);

    const currentVersion = timetable.version !== undefined ? timetable.version : 1;
    const updated = await Timetable.findOneAndUpdate(
      { _id: timetable._id, version: currentVersion },
      { $set: { entries: previewEntries }, $inc: { version: 1 } },
      { returnDocument: 'after' }
    );
    if (!updated) return res.status(409).json({ message: 'TIMETABLE_CHANGED' });

    if (saveRule && proposal?.code) {
      await Constraint.create({
        ...proposal,
        source: 'GEMINI',
        status: 'ACTIVE',
        enabled: true,
      }).catch(() => {});
    }

    await TimetableAuditLog.create({
      timetableId: updated._id,
      version: updated.version,
      userId: req.user ? req.user._id : null,
      action: 'AI_EDIT_APPLIED',
      oldStatus: timetable.status,
      newStatus: updated.status,
      details: { ruleCode: proposal?.code },
    });

    return res.json(updated);
  } catch (err) {
    return res.status(400).json({ message: err.message || 'Failed to apply AI edit' });
  }
});

router.post('/timetables/:id/validate', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { expectedVersion } = req.body || {};
    const timetable = await Timetable.findById(req.params.id).lean();
    if (!timetable) return res.status(404).json({ message: 'Timetable not found' });
    if (timetable.isFixed || timetable.status === 'EXTERNAL_FIXED') {
      return res.status(403).json({ message: 'FIXED_TIMETABLE_READ_ONLY' });
    }
    if (expectedVersion !== undefined && timetable.version !== expectedVersion) {
      return res.status(409).json({ message: 'TIMETABLE_CHANGED', currentVersion: timetable.version });
    }

    const schedulerInput = await buildSchedulerInput(timetable.academicContext, {
      configurationSnapshot: timetable.configurationSnapshot,
      excludeTimetableId: timetable._id,
    });

    // 1. Node validator
    try {
      validateTimetableHardened({ status: timetable.status, timetable: timetable.entries }, schedulerInput);
    } catch (valErr) {
      const clashCodes = new Set(['FACULTY_CONFLICT', 'RESOURCE_CONFLICT', 'DIVISION_CONFLICT', 'BATCH_CONFLICT']);
      return res.json({
        isValid: false,
        nodeValid: false,
        solverFeasible: false,
        errors: [{ code: valErr.code || 'VALIDATION_ERROR', message: valErr.message }],
        needsImpactReport: clashCodes.has(valErr.code),
      });
    }

    // 2. Python CP-SAT feasibility pass locking current assignments around other published/fixed timetables
    const lockedAssignments = (timetable.entries || []).map((e) => ({
      sessionId: String(e.sessionId),
      facultyId: String(e.facultyId),
      resourceId: String(e.resourceId),
      day: e.day,
      periodIds: e.periodIds || [e.startPeriodId],
    }));

    const solverInput = await buildSchedulerInput(timetable.academicContext, {
      configurationSnapshot: timetable.configurationSnapshot,
      excludeTimetableId: timetable._id,
      lockedAssignments,
    });

    const solverResult = await solverQueue.runQueued((job) => runSolverChildProcess(solverInput, job));
    if (solverResult.status !== 'OPTIMAL' && solverResult.status !== 'FEASIBLE') {
      return res.json({
        isValid: false,
        nodeValid: true,
        solverFeasible: false,
        errors: solverResult.diagnostics || [
          { code: solverResult.status || 'INFEASIBLE', message: 'Solver feasibility pass failed.' },
        ],
        needsImpactReport: true,
      });
    }

    const currentVersion = timetable.version !== undefined ? timetable.version : 1;
    let updated = timetable;
    if (['DRAFT', 'REJECTED', 'OPTIMAL', 'FEASIBLE', 'GENERATED'].includes(timetable.status)) {
      updated = await Timetable.findOneAndUpdate(
        { _id: timetable._id, version: currentVersion },
        { $set: { status: 'VALIDATED', validatedAt: new Date(), validatedBy: req.user._id }, $inc: { version: 1 } },
        { returnDocument: 'after' }
      ).lean();
      if (!updated) return res.status(409).json({ message: 'TIMETABLE_CHANGED' });

      await TimetableAuditLog.create({
        timetableId: updated._id,
        version: updated.version,
        userId: req.user ? req.user._id : null,
        action: 'VALIDATED',
        oldStatus: timetable.status,
        newStatus: 'VALIDATED',
      });
    }

    return res.json({
      isValid: true,
      nodeValid: true,
      solverFeasible: true,
      errors: [],
      needsImpactReport: false,
      timetable: updated,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ message: err.message || 'Validation failed' });
  }
});

router.post('/timetables/:id/create-draft', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const source = await Timetable.findById(req.params.id);
    if (!source) return res.status(404).json({ message: 'Not found' });
    if (source.isFixed || source.status === 'EXTERNAL_FIXED') {
      return res.status(403).json({ message: 'FIXED_TIMETABLE_READ_ONLY' });
    }
    
    if (source.status !== 'PUBLISHED' && source.status !== 'APPROVED') {
      return res.status(400).json({ message: 'Can only create draft from PUBLISHED or APPROVED' });
    }

    const newTimetable = new Timetable({
      status: 'DRAFT',
      version: source.version + 1,
      sourceTimetableId: source._id,
      sourceVersion: source.version,
      academicContext: source.academicContext,
      entries: source.entries.map(e => e.toObject()),
      qualityScore: source.qualityScore,
      solverStatistics: source.solverStatistics,
      configurationSnapshot: source.configurationSnapshot,
      constraintSnapshot: source.constraintSnapshot,
      createdBy: req.user ? req.user._id : undefined,
    });

    await newTimetable.save();

    await TimetableAuditLog.create({
      timetableId: newTimetable._id,
      version: newTimetable.version,
      userId: req.user ? req.user._id : null,
      action: 'CREATE_DRAFT',
      oldStatus: source.status,
      newStatus: 'DRAFT',
      details: { sourceTimetableId: source._id, sourceVersion: source.version }
    });

    res.json(newTimetable);
  } catch (error) {
    res.status(500).json({ message: 'Error creating draft', error: error.message });
  }
});

router.post('/timetables/:id/request-approval', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { expectedVersion } = req.body || {};
    const timetable = await Timetable.findById(req.params.id);
    if (!timetable) return res.status(404).json({ message: 'Not found' });
    if (timetable.isFixed || timetable.status === 'EXTERNAL_FIXED') {
      return res.status(403).json({ message: 'FIXED_TIMETABLE_READ_ONLY' });
    }
    if (!['DRAFT', 'VALIDATED', 'OPTIMAL', 'FEASIBLE', 'GENERATED', 'REJECTED'].includes(timetable.status)) {
      return res.status(400).json({ message: 'Invalid status transition' });
    }
    if (expectedVersion !== undefined && timetable.version !== expectedVersion) return res.status(409).json({ message: 'TIMETABLE_CHANGED' });

    const schedulerInput = await buildSchedulerInput(timetable.academicContext, {
      configurationSnapshot: timetable.configurationSnapshot,
      excludeTimetableId: timetable._id,
    });
    try {
      validateTimetableHardened({ status: timetable.status, timetable: timetable.entries }, schedulerInput);
    } catch (valErr) {
      return res.status(400).json({ message: 'Timetable is invalid', error: valErr.message });
    }

    const oldStatus = timetable.status;
    const updated = await Timetable.findOneAndUpdate(
      { _id: timetable._id, version: timetable.version },
      { 
        $set: { status: 'APPROVAL_REQUESTED', approvalRequestedAt: new Date(), approvalRequestedBy: req.user ? req.user._id : null },
        $inc: { version: 1 }
      },
      { returnDocument: 'after' }
    );
    if (!updated) return res.status(409).json({ message: 'TIMETABLE_CHANGED' });

    await TimetableAuditLog.create({
      timetableId: updated._id,
      version: updated.version,
      userId: req.user ? req.user._id : null,
      action: 'REQUEST_APPROVAL',
      oldStatus,
      newStatus: updated.status
    });

    notificationService.notifyApprovalRequested(updated).catch(() => {});

    res.json(updated);
  } catch (error) {
    res.status(500).json({ message: 'Error', error: error.message });
  }
});

router.post('/timetables/:id/approve', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { expectedVersion } = req.body || {};
    const timetable = await Timetable.findById(req.params.id);
    if (!timetable) return res.status(404).json({ message: 'Not found' });
    if (!(await assertHodDepartmentScope(req, timetable))) {
      return res.status(403).json({
        success: false,
        error: {
          code: 'HOD_DEPARTMENT_MISMATCH',
          message: 'HOD can only approve timetables belonging to their own department.',
        },
      });
    }
    if (timetable.isFixed || timetable.status === 'EXTERNAL_FIXED') {
      return res.status(403).json({ message: 'FIXED_TIMETABLE_READ_ONLY' });
    }
    if (timetable.status !== 'APPROVAL_REQUESTED') return res.status(400).json({ message: 'Invalid status transition' });
    if (expectedVersion !== undefined && timetable.version !== expectedVersion) return res.status(409).json({ message: 'TIMETABLE_CHANGED' });

    const schedulerInput = await buildSchedulerInput(timetable.academicContext, {
      configurationSnapshot: timetable.configurationSnapshot,
      excludeTimetableId: timetable._id,
    });
    try {
      validateTimetableHardened({ status: timetable.status, timetable: timetable.entries }, schedulerInput);
    } catch (valErr) {
      return res.status(400).json({ message: 'Timetable is invalid', error: valErr.message });
    }

    const oldStatus = timetable.status;
    const updated = await Timetable.findOneAndUpdate(
      { _id: timetable._id, version: timetable.version },
      { 
        $set: { status: 'APPROVED', approvedAt: new Date(), approvedBy: req.user ? req.user._id : null },
        $inc: { version: 1 }
      },
      { returnDocument: 'after' }
    );
    if (!updated) return res.status(409).json({ message: 'TIMETABLE_CHANGED' });

    await TimetableAuditLog.create({
      timetableId: updated._id,
      version: updated.version,
      userId: req.user ? req.user._id : null,
      action: 'APPROVED',
      oldStatus,
      newStatus: updated.status
    });

    notificationService.notifyApprovalDecision(updated, 'APPROVED').catch(() => {});

    res.json(updated);
  } catch (error) {
    res.status(500).json({ message: 'Error', error: error.message });
  }
});

router.post('/timetables/:id/reject', protect, authorize('ADMIN', 'HOD'), validate(rejectTimetableSchema), async (req, res) => {
  try {
    const { reason, expectedVersion } = req.body || {};
    if (!reason) return res.status(400).json({ message: 'Rejection reason required' });

    const timetable = await Timetable.findById(req.params.id);
    if (!timetable) return res.status(404).json({ message: 'Not found' });
    if (!(await assertHodDepartmentScope(req, timetable))) {
      return res.status(403).json({
        success: false,
        error: {
          code: 'HOD_DEPARTMENT_MISMATCH',
          message: 'HOD can only reject timetables belonging to their own department.',
        },
      });
    }
    if (timetable.isFixed || timetable.status === 'EXTERNAL_FIXED') {
      return res.status(403).json({ message: 'FIXED_TIMETABLE_READ_ONLY' });
    }
    if (timetable.status !== 'APPROVAL_REQUESTED') return res.status(400).json({ message: 'Invalid status transition' });
    if (expectedVersion !== undefined && timetable.version !== expectedVersion) return res.status(409).json({ message: 'TIMETABLE_CHANGED' });

    const oldStatus = timetable.status;
    const updated = await Timetable.findOneAndUpdate(
      { _id: timetable._id, version: timetable.version },
      { 
        $set: { status: 'REJECTED', rejectedAt: new Date(), rejectedBy: req.user ? req.user._id : null, rejectionReason: reason },
        $inc: { version: 1 }
      },
      { returnDocument: 'after' }
    );
    if (!updated) return res.status(409).json({ message: 'TIMETABLE_CHANGED' });

    await TimetableAuditLog.create({
      timetableId: updated._id,
      version: updated.version,
      userId: req.user ? req.user._id : null,
      action: 'REJECTED',
      oldStatus,
      newStatus: updated.status,
      details: { reason }
    });

    notificationService.notifyApprovalDecision(updated, 'REJECTED', reason).catch(() => {});

    res.json(updated);
  } catch (error) {
    res.status(500).json({ message: 'Error', error: error.message });
  }
});

router.post('/timetables/:id/publish', protect, authorize('ADMIN'), async (req, res) => {
  try {
    const { expectedVersion } = req.body || {};
    const timetable = await Timetable.findById(req.params.id);
    if (!timetable) return res.status(404).json({ message: 'Not found' });
    if (timetable.isFixed || timetable.status === 'EXTERNAL_FIXED') {
      return res.status(403).json({ message: 'FIXED_TIMETABLE_READ_ONLY' });
    }
    if (timetable.status !== 'APPROVED') return res.status(400).json({ message: 'Invalid status transition' });
    if (expectedVersion !== undefined && timetable.version !== expectedVersion) return res.status(409).json({ message: 'TIMETABLE_CHANGED' });

    const schedulerInput = await buildSchedulerInput(timetable.academicContext, {
      configurationSnapshot: timetable.configurationSnapshot,
      excludeTimetableId: timetable._id,
    });
    try {
      validateTimetableHardened({ status: timetable.status, timetable: timetable.entries }, schedulerInput);
    } catch (valErr) {
      return res.status(400).json({ message: 'Timetable is invalid', error: valErr.message });
    }

    // Atomic publish
    const oldStatus = timetable.status;
    const updated = await Timetable.findOneAndUpdate(
      { _id: timetable._id, version: timetable.version },
      { 
        $set: { status: 'PUBLISHED', publishedAt: new Date(), publishedBy: req.user ? req.user._id : null },
        $inc: { version: 1 }
      },
      { returnDocument: 'after' }
    );
    if (!updated) return res.status(409).json({ message: 'TIMETABLE_CHANGED' });

    // Archive existing published timetables for the same context
    const existingPublished = await Timetable.find({
      _id: { $ne: updated._id },
      status: 'PUBLISHED',
      'academicContext.academicYearId': updated.academicContext.academicYearId,
      'academicContext.semesterId': updated.academicContext.semesterId,
      'academicContext.departmentId': updated.academicContext.departmentId
    });

    for (const old of existingPublished) {
      if (JSON.stringify(old.academicContext.divisionIds.sort()) === JSON.stringify(updated.academicContext.divisionIds.sort())) {
        const archivedOld = await Timetable.findOneAndUpdate(
          { _id: old._id, version: old.version },
          { $set: { status: 'ARCHIVED' }, $inc: { version: 1 } },
          { returnDocument: 'after' }
        );
        if (archivedOld) {
          await TimetableAuditLog.create({
            timetableId: archivedOld._id,
            version: archivedOld.version,
            userId: req.user ? req.user._id : null,
            action: 'ARCHIVED',
            oldStatus: 'PUBLISHED',
            newStatus: 'ARCHIVED',
            details: { reason: 'Superseded by publication of ' + updated._id }
          });
        }
      }
    }

    await TimetableAuditLog.create({
      timetableId: updated._id,
      version: updated.version,
      userId: req.user ? req.user._id : null,
      action: 'PUBLISHED',
      oldStatus,
      newStatus: updated.status
    });

    await notificationService.notifyPublished(updated).catch(() => {});

    res.json(updated);
  } catch (error) {
    res.status(500).json({ message: 'Error', error: error.message });
  }
});

router.get('/timetables/:id/review-diff', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const timetable = await Timetable.findById(req.params.id)
      .populate('academicContext.departmentId', 'name code')
      .populate('academicContext.semesterId', 'name')
      .populate('academicContext.divisionIds', 'name')
      .lean();
    if (!timetable) return res.status(404).json({ message: 'Timetable not found' });

    let previousTimetable = null;
    if (timetable.sourceTimetableId) {
      previousTimetable = await Timetable.findById(timetable.sourceTimetableId).lean();
    }
    if (!previousTimetable && timetable.academicContext?.semesterId) {
      const semId = timetable.academicContext.semesterId._id || timetable.academicContext.semesterId;
      const deptId = timetable.academicContext.departmentId?._id || timetable.academicContext.departmentId;
      previousTimetable = await Timetable.findOne({
        _id: { $ne: timetable._id },
        status: 'PUBLISHED',
        'academicContext.semesterId': semId,
        ...(deptId ? { 'academicContext.departmentId': deptId } : {}),
      })
        .sort({ publishedAt: -1, version: -1 })
        .lean();
    }

    const [subjects, faculties, resources] = await Promise.all([
      Subject.find({}).select('name code').lean(),
      Faculty.find({}).select('name').lean(),
      Resource.find({}).select('name code').lean(),
    ]);
    const subMap = new Map(subjects.map((s) => [String(s._id), `${s.name} (${s.code})`]));
    const facMap = new Map(faculties.map((f) => [String(f._id), f.name]));
    const resMap = new Map(resources.map((r) => [String(r._id), r.name]));

    const formatSlot = (e) =>
      e ? `${e.day} ${e.startPeriodId} · ${resMap.get(String(e.resourceId)) || 'Room'} · ${facMap.get(String(e.facultyId)) || 'Faculty'}` : 'Not scheduled';

    const prevMap = new Map((previousTimetable?.entries || []).map((e) => [String(e.sessionId), e]));
    const currMap = new Map((timetable.entries || []).map((e) => [String(e.sessionId), e]));
    const allIds = new Set([...prevMap.keys(), ...currMap.keys()]);

    const diff = [];
    for (const sid of allIds) {
      const before = prevMap.get(sid);
      const after = currMap.get(sid);
      const beforeStr = formatSlot(before);
      const afterStr = formatSlot(after);
      const ref = after || before;
      let changeType = 'UNCHANGED';
      if (!before && after) changeType = 'ADDED';
      else if (before && !after) changeType = 'REMOVED';
      else if (beforeStr !== afterStr) changeType = 'MOVED';

      diff.push({
        sessionId: sid,
        subjectName: subMap.get(String(ref?.subjectId)) || sid,
        before: beforeStr,
        after: afterStr,
        changeType,
      });
    }

    return res.json({
      timetable,
      previousTimetable: previousTimetable
        ? { _id: previousTimetable._id, version: previousTimetable.version, status: previousTimetable.status }
        : null,
      diff,
    });
  } catch (err) {
    return res.status(500).json({ message: 'Failed to compute review diff', error: err.message });
  }
});

router.get('/timetables/:id/audit', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const logs = await TimetableAuditLog.find({ timetableId: req.params.id }).sort({ timestamp: -1 });
    res.json(logs);
  } catch (error) {
    res.status(500).json({ message: 'Error', error: error.message });
  }
});

// --- Phase F: Impact Report & Rollback ---
router.post('/impact', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const result = await computeImpactReport({
      ...(req.body || {}),
      userId: req.user?._id,
    });
    return res.json(result);
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      success: false,
      message: err.message,
      error: { code: err.code || 'IMPACT_ERROR', message: err.message },
      diagnostics: err.diagnostics || [],
    });
  }
});

router.get('/impact', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const filter = {};
    if (req.user?.role === 'HOD' && req.user.department) {
      const deptIds = await resolveUserDepartmentIds(req.user.department);
      filter['affectedTimetables.departmentId'] = { $in: deptIds };
    }
    const reports = await ImpactReport.find(filter).sort({ createdAt: -1 }).limit(30).lean();
    return res.json(reports);
  } catch (err) {
    return res.status(500).json({ message: 'Failed to load impact reports', error: err.message });
  }
});

router.get('/impact/:id', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const report = await ImpactReport.findById(req.params.id).lean();
    if (!report) return res.status(404).json({ message: 'Impact report not found' });
    return res.json(report);
  } catch (err) {
    return res.status(500).json({ message: 'Failed to load impact report', error: err.message });
  }
});

router.post('/impact/:id/approve', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const report = await ImpactReport.findById(req.params.id);
    if (!report) return res.status(404).json({ message: 'Impact report not found' });

    const { departmentId } = req.body || {};
    let allowedDeptIds = null;
    if (req.user.role === 'HOD') {
      allowedDeptIds = (await resolveUserDepartmentIds(req.user.department)).map(String);
    } else if (departmentId) {
      allowedDeptIds = [String(departmentId)];
    }

    let matchedAny = false;
    for (const item of report.affectedTimetables) {
      const itemDept = String(item.departmentId);
      if (allowedDeptIds && !allowedDeptIds.includes(itemDept)) continue;
      if (!allowedDeptIds && departmentId && itemDept !== String(departmentId)) continue;
      item.hodApproved = true;
      item.hodApprovedBy = req.user._id;
      item.hodApprovedAt = new Date();
      matchedAny = true;
    }

    if (!matchedAny) {
      return res.status(403).json({
        success: false,
        error: {
          code: 'HOD_DEPARTMENT_MISMATCH',
          message: 'No affected department in this impact report matches your department.',
        },
      });
    }

    if (report.affectedTimetables.every((a) => a.hodApproved)) {
      report.status = 'READY_TO_APPLY';
    }
    await report.save();
    return res.json(report);
  } catch (err) {
    return res.status(500).json({ message: 'Failed to approve impact report', error: err.message });
  }
});

router.post('/impact/:id/reject', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { reason } = req.body || {};
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ message: 'Rejection reason is required' });
    }
    const report = await ImpactReport.findById(req.params.id);
    if (!report) return res.status(404).json({ message: 'Impact report not found' });

    report.status = 'REJECTED';
    report.reason = reason;
    await report.save();
    return res.json(report);
  } catch (err) {
    return res.status(500).json({ message: 'Failed to reject impact report', error: err.message });
  }
});

router.post('/impact/:id/apply', protect, authorize('ADMIN'), async (req, res) => {
  try {
    const result = await applyImpactReport(req.params.id, req.user._id);
    return res.json(result);
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      success: false,
      message: err.message,
      error: { code: err.code || 'APPLY_IMPACT_ERROR', message: err.message },
    });
  }
});

router.post('/timetables/:id/rollback', protect, authorize('ADMIN'), async (req, res) => {
  try {
    const current = await Timetable.findById(req.params.id);
    if (!current) return res.status(404).json({ message: 'Timetable not found' });
    if (current.status !== 'PUBLISHED') {
      return res.status(400).json({ message: 'Rollback is only supported on PUBLISHED timetables' });
    }

    const { targetTimetableId } = req.body || {};
    let archived = null;
    if (targetTimetableId) {
      archived = await Timetable.findById(targetTimetableId).lean();
    } else if (current.sourceTimetableId) {
      archived = await Timetable.findById(current.sourceTimetableId).lean();
    }
    if (!archived) {
      archived = await Timetable.findOne({
        _id: { $ne: current._id },
        status: 'ARCHIVED',
        'academicContext.semesterId': current.academicContext?.semesterId,
        'academicContext.departmentId': current.academicContext?.departmentId,
      })
        .sort({ version: -1, updatedAt: -1 })
        .lean();
    }

    if (!archived) {
      return res.status(404).json({ message: 'No previous archived version available to rollback to.' });
    }

    const restored = await Timetable.create({
      status: 'PUBLISHED',
      version: (current.version || 1) + 1,
      sourceTimetableId: archived._id,
      sourceVersion: archived.version,
      publishedAt: new Date(),
      publishedBy: req.user._id,
      academicContext: archived.academicContext || current.academicContext,
      entries: archived.entries || [],
      qualityScore: archived.qualityScore,
      solverStatistics: archived.solverStatistics,
      configurationSnapshot: archived.configurationSnapshot,
      constraintSnapshot: archived.constraintSnapshot,
      createdBy: req.user._id,
      generationMetadata: {
        solverVersion: `Rollback to v${archived.version}`,
        generationTimestamp: new Date(),
      },
    });

    await Timetable.findByIdAndUpdate(current._id, {
      $set: { status: 'ARCHIVED' },
      $inc: { version: 1 },
    });

    await Promise.all([
      TimetableAuditLog.create({
        timetableId: current._id,
        version: current.version + 1,
        userId: req.user._id,
        action: 'ARCHIVED',
        oldStatus: 'PUBLISHED',
        newStatus: 'ARCHIVED',
        details: { reason: `Rolled back to archived v${archived.version}` },
      }),
      TimetableAuditLog.create({
        timetableId: restored._id,
        version: restored.version,
        userId: req.user._id,
        action: 'ROLLBACK',
        oldStatus: 'ARCHIVED',
        newStatus: 'PUBLISHED',
        details: { restoredFromTimetableId: archived._id, restoredFromVersion: archived.version },
      }),
    ]);

    notificationService.notifyPublished(restored).catch(() => {});

    return res.json(restored);
  } catch (err) {
    return res.status(500).json({ message: 'Rollback failed', error: err.message });
  }
});

module.exports = router;
