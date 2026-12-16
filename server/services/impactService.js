const Timetable = require('../models/Timetable');
const ImpactReport = require('../models/ImpactReport');
const TimetableAuditLog = require('../models/TimetableAuditLog');
const { Subject } = require('../models/Subject');
const { buildSchedulerInput } = require('./schedulerService');
const { runSolverChildProcess } = require('./solverRunner');
const { validateTimetableHardened } = require('./timetableValidator');
const solverQueue = require('./solverQueue');
const notificationService = require('./notificationService');

function entriesConflict(a, b) {
  if (!a || !b || a.day !== b.day) return false;
  const periodsA = new Set(a.periodIds || [a.startPeriodId]);
  const overlap = (b.periodIds || [b.startPeriodId]).some((p) => periodsA.has(p));
  if (!overlap) return false;

  if (a.facultyId && b.facultyId && String(a.facultyId) === String(b.facultyId)) return true;
  if (a.resourceId && b.resourceId && String(a.resourceId) === String(b.resourceId)) return true;
  if (a.divisionId && b.divisionId && String(a.divisionId) === String(b.divisionId)) return true;
  return false;
}

/**
 * Computes an impact report when a timetable change clashes with other PUBLISHED timetables.
 * Enforces a maximum cascade depth of 1 (rejects deeper chains to be resolved manually).
 */
async function computeImpactReport({ timetableId, academicContext, proposedEntries, cascadeDepth = 1, userId }) {
  if (Number(cascadeDepth) > 1) {
    const err = new Error('Impact chain deeper than one level is rejected — please resolve manually.');
    err.statusCode = 400;
    err.code = 'CASCADE_DEPTH_EXCEEDED';
    throw err;
  }

  let sourceTt = null;
  if (timetableId) {
    sourceTt = await Timetable.findById(timetableId).lean();
    if (!sourceTt) {
      const err = new Error('Source timetable not found');
      err.statusCode = 404;
      throw err;
    }
    if ((sourceTt.impactChainDepth || 0) >= 1) {
      const err = new Error('Impact chain deeper than one level is rejected — please resolve manually.');
      err.statusCode = 400;
      err.code = 'CASCADE_DEPTH_EXCEEDED';
      throw err;
    }
  }

  const ctx = academicContext || sourceTt?.academicContext || {};
  const sourceEntries = proposedEntries || sourceTt?.entries || [];
  const semesterId = ctx.semesterId;

  if (!semesterId) {
    const err = new Error('semesterId is required to compute impact');
    err.statusCode = 400;
    throw err;
  }

  // First check if sourceEntries already fit cleanly around published + fixed timetables
  const baseInput = await buildSchedulerInput(ctx, {
    configurationSnapshot: sourceTt?.configurationSnapshot,
    excludeTimetableId: sourceTt?._id,
  });

  let directClash = false;
  try {
    validateTimetableHardened({ status: 'DRAFT', timetable: sourceEntries }, baseInput);
  } catch {
    directClash = true;
  }

  if (!directClash) {
    return {
      hasImpact: false,
      status: 'NO_IMPACT',
      message: 'No existing published timetables are impacted.',
      affectedTimetables: [],
    };
  }

  // Find PUBLISHED timetables in the same semester that clash with sourceEntries
  const otherPublished = await Timetable.find({
    status: 'PUBLISHED',
    'academicContext.semesterId': semesterId,
    ...(sourceTt?._id ? { _id: { $ne: sourceTt._id } } : {}),
  })
    .populate('academicContext.departmentId', 'name code')
    .lean();

  const clashingPubs = [];
  for (const pub of otherPublished) {
    const hasOverlap = (pub.entries || []).some((pe) =>
      sourceEntries.some((se) => entriesConflict(pe, se))
    );
    if (hasOverlap) {
      if ((pub.impactChainDepth || 0) >= 1) {
        const err = new Error('Impact chain deeper than one level is rejected — please resolve manually.');
        err.statusCode = 400;
        err.code = 'CASCADE_DEPTH_EXCEEDED';
        throw err;
      }
      clashingPubs.push(pub);
    }
  }

  if (clashingPubs.length === 0) {
    const err = new Error(
      'Conflict is with an external fixed timetable or internal constraint that cannot be resolved by moving another published timetable — resolve manually.'
    );
    err.statusCode = 400;
    err.code = 'UNRESOLVABLE_FIXED_CONFLICT';
    throw err;
  }

  // Combined min-disruption re-solve: keep sourceEntries locked, let clashingPubs sessions move minimally
  const combinedDivisionIds = Array.from(
    new Set([
      ...(ctx.divisionIds || []).map(String),
      ...clashingPubs.flatMap((p) => (p.academicContext?.divisionIds || []).map(String)),
    ])
  );

  // Exclude clashingPubs from fixedOccupancy by passing their divisionIds in combinedDivisionIds,
  // while keeping all unaffected PUBLISHED + EXTERNAL_FIXED timetables fixed!
  const lockedAssignments = sourceEntries.map((e) => ({
    sessionId: String(e.sessionId),
    facultyId: String(e.facultyId),
    resourceId: String(e.resourceId),
    day: e.day,
    periodIds: e.periodIds || [e.startPeriodId],
  }));

  const previousAssignments = [
    ...sourceEntries,
    ...clashingPubs.flatMap((p) => p.entries || []),
  ].map((e) => ({
    sessionId: String(e.sessionId),
    facultyId: String(e.facultyId),
    resourceId: String(e.resourceId),
    day: e.day,
    startPeriodId: e.startPeriodId,
  }));

  const combinedInput = await buildSchedulerInput(
    { semesterId, divisionIds: combinedDivisionIds },
    {
      configurationSnapshot: sourceTt?.configurationSnapshot,
      excludeTimetableId: sourceTt?._id,
      lockedAssignments,
      previousAssignments,
      minimizeChanges: true,
    }
  );

  // Keep only sessions belonging to source + clashingPubs
  const allowedSessionIds = new Set([
    ...sourceEntries.map((e) => String(e.sessionId)),
    ...clashingPubs.flatMap((p) => (p.entries || []).map((e) => String(e.sessionId))),
  ]);
  combinedInput.sessions = combinedInput.sessions.filter((s) => allowedSessionIds.has(String(s.id)));

  const solverResult = await solverQueue.runQueued((job) => runSolverChildProcess(combinedInput, job));
  if (solverResult.status !== 'OPTIMAL' && solverResult.status !== 'FEASIBLE') {
    const err = new Error(
      'Impact chain deeper than one level or infeasible around fixed/unaffected timetables — resolve manually.'
    );
    err.statusCode = 400;
    err.code = 'CASCADE_DEPTH_EXCEEDED';
    err.diagnostics = solverResult.diagnostics || [];
    throw err;
  }

  const solvedBySession = new Map((solverResult.timetable || []).map((e) => [String(e.sessionId), e]));
  const subjects = await Subject.find({}).select('name code').lean();
  const subNameMap = new Map(subjects.map((s) => [String(s._id), `${s.name} (${s.code})`]));

  const affectedTimetables = [];
  for (const pub of clashingPubs) {
    const newEntries = [];
    const movedSessions = [];
    for (const oldEntry of pub.entries || []) {
      const sid = String(oldEntry.sessionId);
      const solved = solvedBySession.get(sid);
      const nextEntry = solved
        ? {
            ...oldEntry,
            facultyId: solved.facultyId,
            resourceId: solved.resourceId,
            day: solved.day,
            startPeriodId: solved.startPeriodId,
            periodIds: solved.periodIds,
          }
        : oldEntry;
      newEntries.push(nextEntry);

      if (
        oldEntry.day !== nextEntry.day ||
        oldEntry.startPeriodId !== nextEntry.startPeriodId ||
        String(oldEntry.resourceId) !== String(nextEntry.resourceId) ||
        String(oldEntry.facultyId) !== String(nextEntry.facultyId)
      ) {
        movedSessions.push({
          sessionId: sid,
          subjectName: subNameMap.get(String(oldEntry.subjectId)) || sid,
          reason: 'Slot occupied by new/updated timetable',
          before: `${oldEntry.day} ${oldEntry.startPeriodId}`,
          after: `${nextEntry.day} ${nextEntry.startPeriodId}`,
        });
      }
    }

    if (movedSessions.length > 0) {
      const deptObj = pub.academicContext?.departmentId;
      affectedTimetables.push({
        timetableId: pub._id,
        departmentId: deptObj?._id || deptObj,
        departmentName: deptObj?.name || 'Department',
        sourceVersion: pub.version,
        hodApproved: false,
        proposedEntries: newEntries,
        movedSessions,
      });
    }
  }

  if (affectedTimetables.length === 0) {
    return {
      hasImpact: false,
      status: 'NO_IMPACT',
      message: 'No existing published sessions need to move.',
      affectedTimetables: [],
    };
  }

  const report = await ImpactReport.create({
    sourceTimetableId: sourceTt?._id,
    academicContext: {
      semesterId,
      departmentId: ctx.departmentId,
      divisionIds: ctx.divisionIds || [],
    },
    status: 'PENDING_HOD_APPROVALS',
    reason: `Requires moving ${affectedTimetables.reduce((s, a) => s + a.movedSessions.length, 0)} session(s) across ${affectedTimetables.length} timetable(s).`,
    cascadeDepth: Number(cascadeDepth) || 1,
    affectedTimetables,
    createdBy: userId || undefined,
  });

  const deptIds = affectedTimetables.map((a) => a.departmentId).filter(Boolean);
  notificationService
    .notifyImpactRequested(deptIds, `Impact review required: ${report.reason}`, { impactReportId: report._id })
    .catch(() => {});

  return {
    hasImpact: true,
    ...report.toObject(),
  };
}

/**
 * Applies an approved impact report by creating new DRAFT v+1 versions for affected timetables.
 */
async function applyImpactReport(reportId, userId) {
  const report = await ImpactReport.findById(reportId);
  if (!report) {
    const err = new Error('Impact report not found');
    err.statusCode = 404;
    throw err;
  }
  if (report.status === 'APPLIED') {
    const err = new Error('Impact report has already been applied');
    err.statusCode = 400;
    throw err;
  }
  const unapproved = report.affectedTimetables.filter((a) => !a.hodApproved);
  if (unapproved.length > 0) {
    const err = new Error(
      `Cannot apply impact report until all affected HODs approve (${unapproved.map((u) => u.departmentName).join(', ')} pending).`
    );
    err.statusCode = 400;
    err.code = 'PENDING_HOD_APPROVALS';
    throw err;
  }

  const createdDrafts = [];
  for (const item of report.affectedTimetables) {
    const source = await Timetable.findById(item.timetableId).lean();
    if (!source) continue;

    const draft = await Timetable.create({
      status: 'DRAFT',
      version: (source.version || 1) + 1,
      sourceTimetableId: source._id,
      sourceVersion: source.version,
      impactChainDepth: 1,
      impactReportId: report._id,
      academicContext: source.academicContext,
      entries: item.proposedEntries,
      configurationSnapshot: source.configurationSnapshot,
      constraintSnapshot: source.constraintSnapshot,
      createdBy: userId || undefined,
      generationMetadata: {
        solverVersion: 'OR-Tools CP-SAT (Min-Disruption Impact)',
        generationTimestamp: new Date(),
      },
    });

    item.createdDraftTimetableId = draft._id;
    createdDrafts.push(draft);

    await TimetableAuditLog.create({
      timetableId: draft._id,
      version: draft.version,
      userId: userId || null,
      action: 'IMPACT_DRAFT_CREATED',
      oldStatus: source.status,
      newStatus: 'DRAFT',
      details: {
        impactReportId: report._id,
        sourceTimetableId: source._id,
        movedCount: item.movedSessions.length,
      },
    });
  }

  report.status = 'APPLIED';
  report.appliedAt = new Date();
  report.appliedBy = userId || undefined;
  await report.save();

  return { report, createdDrafts };
}

module.exports = {
  computeImpactReport,
  applyImpactReport,
};
