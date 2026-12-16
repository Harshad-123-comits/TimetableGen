const express = require('express');
const router = express.Router();
const { spawn } = require('child_process');
const { buildSchedulerInput } = require('../services/schedulerService');
const constraintConflictAnalyzer = require('../services/constraintConflictAnalyzer');
const solverQueue = require('../services/solverQueue');
const { getPythonExecutable, getSchedulerScriptPath } = require('../config/python');
const Timetable = require('../models/Timetable');
const TimetableAuditLog = require('../models/TimetableAuditLog');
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

  const pythonExe = getPythonExecutable();
  const scriptPath = getSchedulerScriptPath();
  const inputString = JSON.stringify(schedulerInput);

  const result = await new Promise((resolve, reject) => {
    const pythonProcess = spawn(pythonExe, [scriptPath]);
    if (job) job.childProcess = pythonProcess;
    solverQueue.registerChild(pythonProcess);

    let stdoutData = '';
    let stderrData = '';
    let isTimeout = false;

    const timeout = setTimeout(() => {
      isTimeout = true;
      pythonProcess.kill('SIGTERM');
    }, 120000);

    pythonProcess.stdout.on('data', (data) => { stdoutData += data.toString(); });
    pythonProcess.stderr.on('data', (data) => { stderrData += data.toString(); });

    pythonProcess.stdin.write(inputString);
    pythonProcess.stdin.end();

    pythonProcess.on('error', (err) => {
      clearTimeout(timeout);
      const e = new Error('Solver process failed to start');
      e.statusCode = 500;
      e.diagnostics = [{ code: 'SCHEDULER_PROCESS_ERROR', message: err.message }];
      reject(e);
    });

    pythonProcess.on('close', (code) => {
      clearTimeout(timeout);
      if (job && job.cancelRequested) {
        const e = new Error('Cancelled by user');
        e.statusCode = 499;
        return reject(e);
      }
      if (isTimeout) {
        const e = new Error('Solver timed out');
        e.statusCode = 504;
        e.diagnostics = [{ code: 'SCHEDULER_TIMEOUT', message: 'Solver exceeded 2-minute time limit.' }];
        return reject(e);
      }
      if (code !== 0 && !stdoutData.trim()) {
        const e = new Error('Solver failed');
        e.statusCode = 500;
        e.diagnostics = [{ code: 'SCHEDULER_RUNTIME_ERROR', message: stderrData }];
        return reject(e);
      }
      try {
        resolve(JSON.parse(stdoutData));
      } catch (parseError) {
        const e = new Error('Validation/Parse error');
        e.statusCode = 500;
        e.diagnostics = [{ code: 'SCHEDULER_RUNTIME_ERROR', message: parseError.message }];
        reject(e);
      }
    });
  });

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

router.get('/timetables', protect, async (req, res) => {
  try {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.department) filter['academicContext.departmentId'] = req.query.department;
    if (req.query.semester) filter['academicContext.semesterId'] = req.query.semester;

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
    if (!['DRAFT', 'VALIDATED'].includes(timetable.status)) return res.status(400).json({ message: 'Invalid status transition' });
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

    res.json(updated);
  } catch (error) {
    res.status(500).json({ message: 'Error', error: error.message });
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

module.exports = router;
