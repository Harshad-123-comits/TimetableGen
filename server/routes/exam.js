const express = require('express');
const router = express.Router();
const ExamConfig = require('../models/ExamConfig');
const ExamTimetable = require('../models/ExamTimetable');
const { protect, authorize } = require('../middleware/authMiddleware');
const { expensiveLimiter } = require('../middleware/rateLimitMiddleware');
const solverQueue = require('../services/solverQueue');
const { runSolverChildProcess } = require('../services/solverRunner');
const { canUserApproveDepartment } = require('../utils/departmentScope');
const {
  notifyApprovalRequested,
  notifyApprovalDecision,
  notifyPublished,
} = require('../services/notificationService');
const {
  EXAM_SOLVER_PATH,
  getExamSetupSummary,
  saveExamSetup,
  parseExamRuleWithAi,
  runExamPrecheck,
  buildExamSolverInput,
  generateExamCsv,
  generateExamPdf,
  logExamAudit,
} = require('../services/examService');

router.get('/setup-summary', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { academicYearId, semesterId, departmentId, years } = req.query;
    const yearList = years ? String(years).split(',').map((s) => s.trim()).filter(Boolean) : [];
    const summary = await getExamSetupSummary({ academicYearId, semesterId, departmentId, years: yearList });
    res.json(summary);
  } catch (err) {
    res.status(err.statusCode || 500).json({ message: err.message });
  }
});

router.post('/configs', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const saved = await saveExamSetup(req.body || {}, req.user._id);
    res.status(201).json(saved);
  } catch (err) {
    res.status(err.statusCode || 400).json({ message: err.message });
  }
});

router.get('/configs/:id', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const config = await ExamConfig.findById(req.params.id).lean();
    if (!config) return res.status(404).json({ message: 'Exam config not found' });
    res.json(config);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/rules/ai-parse', protect, expensiveLimiter, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { prompt } = req.body || {};
    if (!prompt || !String(prompt).trim()) {
      return res.status(400).json({ message: 'Rule prompt text is required' });
    }
    const proposal = await parseExamRuleWithAi(prompt);
    res.json({ status: 'PROPOSAL', rule: proposal });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/precheck', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { configId } = req.body || {};
    if (!configId) return res.status(400).json({ message: 'configId is required' });
    const report = await runExamPrecheck(configId);
    res.json(report);
  } catch (err) {
    res.status(err.statusCode || 500).json({ message: err.message });
  }
});

router.post('/jobs', protect, expensiveLimiter, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { configId, baseTimetableId } = req.body || {};
    if (!configId) return res.status(400).json({ message: 'configId is required' });

    const precheck = await runExamPrecheck(configId);
    if (!precheck.canGenerate) {
      return res.status(422).json({
        success: false,
        error: {
          code: 'PRECHECK_FAILED',
          message: 'Resolve blocking exam setup errors before generation.',
          details: precheck.errors,
        },
        precheck,
      });
    }

    let existingEntries = [];
    if (baseTimetableId) {
      const existing = await ExamTimetable.findById(baseTimetableId).lean();
      if (existing?.entries) existingEntries = existing.entries;
    }

    const { configDoc, solverInput } = await buildExamSolverInput(configId, existingEntries);

    const job = solverQueue.enqueueJob(async (activeJob) => {
      activeJob.progress = 20;
      const result = await runSolverChildProcess(solverInput, activeJob, EXAM_SOLVER_PATH);
      activeJob.progress = 85;

      if (result.status !== 'OPTIMAL' && result.status !== 'FEASIBLE') {
        const failed = new Error('Exam solver returned INFEASIBLE');
        failed.statusCode = 422;
        failed.diagnostics = result.diagnostics || [];
        throw failed;
      }

      const timetable = await ExamTimetable.create({
        status: 'DRAFT',
        version: 1,
        examConfigId: configDoc._id,
        academicContext: {
          academicYearId: configDoc.academicYearId,
          semesterId: configDoc.semesterId,
          departmentId: configDoc.departmentId,
          years: configDoc.years || [],
        },
        entries: result.assignments || [],
        solverStatistics: result.statistics || {},
        createdBy: req.user._id,
      });

      await logExamAudit({
        timetableId: timetable._id,
        version: 1,
        userId: req.user._id,
        action: 'GENERATED',
        newStatus: 'DRAFT',
        details: { examCount: (result.assignments || []).length },
      });

      return { timetableId: timetable._id.toString(), status: result.status };
    }, req.user._id.toString());

    res.status(202).json({
      jobId: job.id,
      status: job.status,
      progress: job.progress,
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ message: err.message, ...(err.diagnostics ? { diagnostics: err.diagnostics } : {}) });
  }
});

router.get('/timetables', protect, async (req, res) => {
  try {
    const filter = {};
    if (req.query.departmentId) filter['academicContext.departmentId'] = req.query.departmentId;
    if (req.query.semesterId) filter['academicContext.semesterId'] = req.query.semesterId;
    if (req.query.status) filter.status = req.query.status;

    const list = await ExamTimetable.find(filter)
      .sort({ createdAt: -1 })
      .limit(50)
      .populate('academicContext.departmentId', 'name code')
      .populate('academicContext.semesterId', 'name')
      .lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/timetables/:id', protect, async (req, res) => {
  try {
    const tt = await ExamTimetable.findById(req.params.id)
      .populate('academicContext.departmentId', 'name code')
      .populate('academicContext.semesterId', 'name')
      .populate('entries.roomAllocations.invigilatorIds', 'name employeeId')
      .lean();
    if (!tt) return res.status(404).json({ message: 'Exam timetable not found' });
    res.json(tt);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.patch('/timetables/:id/lock', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { examSessionId, locked } = req.body || {};
    const tt = await ExamTimetable.findById(req.params.id);
    if (!tt) return res.status(404).json({ message: 'Exam timetable not found' });
    if (tt.status === 'PUBLISHED') {
      return res.status(403).json({ message: 'Published exam timetable is read-only' });
    }
    const idx = tt.entries.findIndex((e) => String(e.examSessionId) === String(examSessionId));
    if (idx === -1) return res.status(404).json({ message: 'Exam entry not found' });

    tt.entries[idx].locked = Boolean(locked);
    tt.markModified('entries');
    await tt.save();
    res.json(tt);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put('/timetables/:id/move', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { examSessionId, targetDate, targetSlotId, expectedVersion } = req.body || {};
    const tt = await ExamTimetable.findById(req.params.id);
    if (!tt) return res.status(404).json({ message: 'Exam timetable not found' });
    if (tt.status === 'PUBLISHED') return res.status(403).json({ message: 'Published exam timetable is read-only' });
    if (expectedVersion !== undefined && tt.version !== expectedVersion) {
      return res.status(409).json({ error: { code: 'TIMETABLE_CHANGED', message: 'Exam timetable modified. Please reload.' } });
    }

    const idx = tt.entries.findIndex((e) => String(e.examSessionId) === String(examSessionId));
    if (idx === -1) return res.status(404).json({ message: 'Exam entry not found' });
    const moving = tt.entries[idx];

    // Check year clash at target (date, slotId)
    const clash = tt.entries.find(
      (other, oIdx) =>
        oIdx !== idx &&
        other.date === targetDate &&
        other.slotId === targetSlotId &&
        other.year === moving.year &&
        (other.groupKey === moving.groupKey || other.groupKey === 'ALL' || moving.groupKey === 'ALL')
    );
    if (clash) {
      return res.status(400).json({
        message: `Student group clash: ${clash.subjectCode || clash.subjectName} (${clash.year}) is already in that slot.`,
      });
    }

    const config = await ExamConfig.findById(tt.examConfigId).lean();
    const slotObj = (config?.slots || []).find((s) => s.id === targetSlotId);
    tt.entries[idx].date = targetDate;
    tt.entries[idx].slotId = targetSlotId;
    if (slotObj) {
      tt.entries[idx].slotName = slotObj.name;
      tt.entries[idx].startTime = slotObj.startTime;
      tt.entries[idx].endTime = slotObj.endTime;
    }
    tt.version += 1;
    tt.markModified('entries');
    await tt.save();

    await logExamAudit({
      timetableId: tt._id,
      version: tt.version,
      userId: req.user._id,
      action: 'MOVE_SESSION',
      oldStatus: tt.status,
      newStatus: tt.status,
      details: { examSessionId, targetDate, targetSlotId },
    });
    res.json(tt);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/timetables/:id/request-approval', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { expectedVersion } = req.body || {};
    const tt = await ExamTimetable.findById(req.params.id);
    if (!tt) return res.status(404).json({ message: 'Exam timetable not found' });
    if (expectedVersion !== undefined && tt.version !== expectedVersion) {
      return res.status(409).json({ error: { code: 'TIMETABLE_CHANGED', message: 'Exam timetable changed.' } });
    }
    const oldStatus = tt.status;
    tt.status = 'APPROVAL_REQUESTED';
    tt.version += 1;
    tt.approvalRequestedAt = new Date();
    tt.approvalRequestedBy = req.user._id;
    await tt.save();

    await logExamAudit({
      timetableId: tt._id,
      version: tt.version,
      userId: req.user._id,
      action: 'REQUEST_APPROVAL',
      oldStatus,
      newStatus: 'APPROVAL_REQUESTED',
    });
    await notifyApprovalRequested(tt);
    res.json(tt);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/timetables/:id/approve', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { expectedVersion } = req.body || {};
    const tt = await ExamTimetable.findById(req.params.id);
    if (!tt) return res.status(404).json({ message: 'Exam timetable not found' });
    if (tt.status !== 'APPROVAL_REQUESTED') {
      return res.status(400).json({ message: 'Exam timetable is not awaiting approval' });
    }
    if (expectedVersion !== undefined && tt.version !== expectedVersion) {
      return res.status(409).json({ error: { code: 'TIMETABLE_CHANGED', message: 'Exam timetable changed.' } });
    }

    const canApprove = await canUserApproveDepartment(req.user, tt.academicContext?.departmentId);
    if (!canApprove) {
      return res.status(403).json({
        error: { code: 'HOD_DEPARTMENT_MISMATCH', message: 'HOD can only approve exam timetables in their own department.' },
      });
    }

    const oldStatus = tt.status;
    tt.status = 'APPROVED';
    tt.version += 1;
    tt.approvedAt = new Date();
    tt.approvedBy = req.user._id;
    await tt.save();

    await logExamAudit({
      timetableId: tt._id,
      version: tt.version,
      userId: req.user._id,
      action: 'APPROVED',
      oldStatus,
      newStatus: 'APPROVED',
    });
    await notifyApprovalDecision(tt, 'APPROVED');
    res.json(tt);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/timetables/:id/reject', protect, authorize('ADMIN', 'HOD'), async (req, res) => {
  try {
    const { reason, expectedVersion } = req.body || {};
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ message: 'Rejection reason is required' });
    }
    const tt = await ExamTimetable.findById(req.params.id);
    if (!tt) return res.status(404).json({ message: 'Exam timetable not found' });
    if (tt.status !== 'APPROVAL_REQUESTED') {
      return res.status(400).json({ message: 'Exam timetable is not awaiting approval' });
    }
    if (expectedVersion !== undefined && tt.version !== expectedVersion) {
      return res.status(409).json({ error: { code: 'TIMETABLE_CHANGED', message: 'Exam timetable changed.' } });
    }

    const canApprove = await canUserApproveDepartment(req.user, tt.academicContext?.departmentId);
    if (!canApprove) {
      return res.status(403).json({
        error: { code: 'HOD_DEPARTMENT_MISMATCH', message: 'HOD can only reject exam timetables in their own department.' },
      });
    }

    const oldStatus = tt.status;
    tt.status = 'REJECTED';
    tt.version += 1;
    tt.rejectedAt = new Date();
    tt.rejectedBy = req.user._id;
    tt.rejectionReason = String(reason).trim();
    await tt.save();

    await logExamAudit({
      timetableId: tt._id,
      version: tt.version,
      userId: req.user._id,
      action: 'REJECTED',
      oldStatus,
      newStatus: 'REJECTED',
      details: { reason: tt.rejectionReason },
    });
    await notifyApprovalDecision(tt, 'REJECTED', tt.rejectionReason);
    res.json(tt);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post('/timetables/:id/publish', protect, authorize('ADMIN'), async (req, res) => {
  try {
    const { expectedVersion } = req.body || {};
    const tt = await ExamTimetable.findById(req.params.id);
    if (!tt) return res.status(404).json({ message: 'Exam timetable not found' });
    if (tt.status !== 'APPROVED') {
      return res.status(400).json({ message: 'Exam timetable must be APPROVED before publishing' });
    }
    if (expectedVersion !== undefined && tt.version !== expectedVersion) {
      return res.status(409).json({ error: { code: 'TIMETABLE_CHANGED', message: 'Exam timetable changed.' } });
    }

    // Archive prior PUBLISHED exam timetable for same department + semester
    const previous = await ExamTimetable.find({
      _id: { $ne: tt._id },
      status: 'PUBLISHED',
      'academicContext.departmentId': tt.academicContext?.departmentId,
      'academicContext.semesterId': tt.academicContext?.semesterId,
    });
    for (const prev of previous) {
      prev.status = 'ARCHIVED';
      prev.version += 1;
      await prev.save();
    }

    const oldStatus = tt.status;
    tt.status = 'PUBLISHED';
    tt.version += 1;
    tt.publishedAt = new Date();
    tt.publishedBy = req.user._id;
    await tt.save();

    await logExamAudit({
      timetableId: tt._id,
      version: tt.version,
      userId: req.user._id,
      action: 'PUBLISHED',
      oldStatus,
      newStatus: 'PUBLISHED',
    });

    // Reuse notifyPublished (build compatible entries with facultyId from invigilators)
    const invigEntries = (tt.entries || []).flatMap((e) =>
      (e.roomAllocations || []).flatMap((ra) => (ra.invigilatorIds || []).map((fid) => ({ facultyId: fid })))
    );
    await notifyPublished({
      _id: tt._id,
      version: tt.version,
      academicContext: tt.academicContext,
      entries: invigEntries,
    });

    res.json(tt);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/timetables/:id/export/csv', protect, async (req, res) => {
  try {
    const tt = await ExamTimetable.findById(req.params.id).lean();
    if (!tt) return res.status(404).json({ message: 'Exam timetable not found' });
    const view = ['date', 'year', 'room', 'invigilator'].includes(req.query.view) ? req.query.view : 'date';
    const csv = await generateExamCsv(tt, view);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=exam-${tt._id}-${view}.csv`);
    res.status(200).send(csv);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/timetables/:id/export/pdf', protect, async (req, res) => {
  try {
    const tt = await ExamTimetable.findById(req.params.id).lean();
    if (!tt) return res.status(404).json({ message: 'Exam timetable not found' });
    const view = ['date', 'year', 'room', 'invigilator'].includes(req.query.view) ? req.query.view : 'date';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=exam-${tt._id}-${view}.pdf`);
    await generateExamPdf(tt, res, view);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
