const { Subject, TeachingSession } = require('../models/Subject');
const CollegeConfig = require('../models/CollegeConfig');
const Timetable = require('../models/Timetable');

const LOCKED_TIMETABLE_STATUSES = ['PUBLISHED', 'APPROVED', 'APPROVAL_REQUESTED'];

function buildSessionPayloadFromSubject(subject, sessionIndex) {
  return {
    subjectId: subject._id,
    divisionId: subject.divisionId,
    batchId: subject.batchId,
    sessionIndex,
    type: subject.type,
    durationPeriods: subject.periodsPerSession,
    requiredResourceTypeId: subject.requiredResourceTypeId,
    minimumCapacity: subject.minimumCapacity,
    requiredEquipmentIds: subject.requiredEquipmentIds || [],
    laboratoryMandatory: Boolean(subject.laboratoryMandatory),
    preferredResourceId: subject.preferredResourceId,
    minimumWorkstations: subject.minimumWorkstations,
    requiredSimultaneousBatches: subject.requiredSimultaneousBatches || 1,
    isElective: Boolean(subject.isElective),
    electiveGroup: subject.electiveGroup,
    isShared: Boolean(subject.isShared),
    sharedDivisionIds: subject.sharedDivisionIds || [],
    allowCrossDepartmentFaculty: Boolean(subject.allowCrossDepartmentFaculty),
    allowCrossDepartmentResources: Boolean(subject.allowCrossDepartmentResources),
    eligibleFacultyIds: subject.eligibleFacultyIds || [],
  };
}

class SessionGenerationService {
  /**
   * Validate subject configuration against global constraints
   */
  static async validateSubject(subjectData) {
    const config = await CollegeConfig.findOne({ isActive: true });
    if (!config) throw new Error('College configuration is missing. Cannot validate subject.');

    const periodsPerSession = subjectData.periodsPerSession || subjectData.labBlockLength || 1;

    if (!subjectData.eligibleFacultyIds || subjectData.eligibleFacultyIds.length === 0) {
      throw new Error(`Subject ${subjectData.name} has no eligible faculty assigned.`);
    }

    if (subjectData.requiredPeriodsPerWeek % periodsPerSession !== 0) {
      throw new Error(
        `Subject ${subjectData.name} requires ${subjectData.requiredPeriodsPerWeek} periods/week, but periods per session is ${periodsPerSession}. It must be perfectly divisible.`
      );
    }

    let maxConsecutiveAvailable = 0;
    let currentConsecutive = 0;

    for (const p of config.periods) {
      if (p.type === 'TEACHING') {
        currentConsecutive++;
        if (currentConsecutive > maxConsecutiveAvailable) {
          maxConsecutiveAvailable = currentConsecutive;
        }
      } else {
        currentConsecutive = 0;
      }
    }

    if (periodsPerSession > maxConsecutiveAvailable) {
      throw new Error(
        `Lab session duration is impossible. Subject requires ${periodsPerSession} consecutive periods, but the maximum available in college config is ${maxConsecutiveAvailable}.`
      );
    }
  }

  /**
   * Check whether a subject's sessions are referenced by a PUBLISHED/APPROVED/APPROVAL_REQUESTED timetable.
   */
  static async findReferencingPublishedTimetables(subjectId) {
    const existingSessions = await TeachingSession.find({ subjectId }).select('_id').lean();
    const sessionIds = existingSessions.map((s) => s._id);

    const orClauses = [{ 'entries.subjectId': subjectId }];
    if (sessionIds.length > 0) {
      orClauses.push({ 'entries.sessionId': { $in: sessionIds } });
    }

    return Timetable.find({
      status: { $in: LOCKED_TIMETABLE_STATUSES },
      $or: orClauses,
    })
      .select('_id status version')
      .lean();
  }

  /**
   * Create or update subject and safely generate/update its sessions.
   * Never silently deletes sessions used in a published/approved timetable.
   */
  static async generateSessionsForSubject(subjectData, subjectId = null) {
    const normalizedInput = { ...subjectData };
    if (normalizedInput.labBlockLength !== undefined && normalizedInput.periodsPerSession === undefined) {
      normalizedInput.periodsPerSession = normalizedInput.labBlockLength;
    }

    if (subjectId) {
      const existingSubject = await Subject.findById(subjectId);
      if (!existingSubject) {
        const err = new Error('Subject not found');
        err.statusCode = 404;
        throw err;
      }

      const merged = { ...existingSubject.toObject(), ...normalizedInput };
      await this.validateSubject(merged);

      const structuralChanged =
        (normalizedInput.requiredPeriodsPerWeek !== undefined &&
          normalizedInput.requiredPeriodsPerWeek !== existingSubject.requiredPeriodsPerWeek) ||
        (normalizedInput.periodsPerSession !== undefined &&
          normalizedInput.periodsPerSession !== existingSubject.periodsPerSession) ||
        (normalizedInput.type !== undefined && normalizedInput.type !== existingSubject.type) ||
        (normalizedInput.divisionId !== undefined &&
          String(normalizedInput.divisionId) !== String(existingSubject.divisionId)) ||
        (normalizedInput.batchId !== undefined &&
          String(normalizedInput.batchId || '') !== String(existingSubject.batchId || ''));

      const lockedRefs = await this.findReferencingPublishedTimetables(existingSubject._id);

      if (lockedRefs.length > 0 && structuralChanged) {
        const err = new Error(
          `Cannot regenerate sessions for ${existingSubject.name}: sessions are used in a ${lockedRefs[0].status} timetable (v${lockedRefs[0].version}). Update the timetable via a new draft instead.`
        );
        err.statusCode = 409;
        err.code = 'SUBJECT_IN_PUBLISHED_TIMETABLE';
        throw err;
      }

      const subject = await Subject.findByIdAndUpdate(subjectId, normalizedInput, {
        returnDocument: 'after',
        runValidators: true,
      });

      if (lockedRefs.length > 0 && !structuralChanged) {
        // Safe in-place metadata update so existing sessionIds stay intact
        const existingSessions = await TeachingSession.find({ subjectId: subject._id }).sort({ sessionIndex: 1 });
        for (const sess of existingSessions) {
          const updatedFields = buildSessionPayloadFromSubject(subject, sess.sessionIndex);
          Object.assign(sess, updatedFields);
          await sess.save();
        }
        return { subject, sessions: existingSessions, preservedExistingSessions: true };
      }

      await TeachingSession.deleteMany({ subjectId: subject._id });
      const numSessions = subject.requiredPeriodsPerWeek / subject.periodsPerSession;
      const sessions = [];
      for (let i = 1; i <= numSessions; i++) {
        sessions.push(buildSessionPayloadFromSubject(subject, i));
      }
      const createdSessions = await TeachingSession.insertMany(sessions);
      return { subject, sessions: createdSessions };
    }

    await this.validateSubject(normalizedInput);
    const subject = await Subject.create(normalizedInput);

    const numSessions = subject.requiredPeriodsPerWeek / subject.periodsPerSession;
    const sessions = [];
    for (let i = 1; i <= numSessions; i++) {
      sessions.push(buildSessionPayloadFromSubject(subject, i));
    }
    const createdSessions = await TeachingSession.insertMany(sessions);
    return { subject, sessions: createdSessions };
  }
}

module.exports = SessionGenerationService;
