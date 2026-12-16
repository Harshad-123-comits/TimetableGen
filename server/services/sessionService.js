const { Subject, TeachingSession } = require('../models/Subject');
const CollegeConfig = require('../models/CollegeConfig');

class SessionGenerationService {
  /**
   * Validate subject configuration against global constraints
   */
  static async validateSubject(subjectData) {
    const config = await CollegeConfig.findOne({ isActive: true });
    if (!config) throw new Error("College configuration is missing. Cannot validate subject.");

    // Check 1: Must have eligible faculty
    if (!subjectData.eligibleFacultyIds || subjectData.eligibleFacultyIds.length === 0) {
      throw new Error(`Subject ${subjectData.name} has no eligible faculty assigned.`);
    }

    // Check 2: Are the required periods perfectly divisible by periods per session?
    if (subjectData.requiredPeriodsPerWeek % subjectData.periodsPerSession !== 0) {
      throw new Error(`Subject ${subjectData.name} requires ${subjectData.requiredPeriodsPerWeek} periods/week, but periods per session is ${subjectData.periodsPerSession}. It must be perfectly divisible.`);
    }

    // Check 3: Is the duration impossible?
    // Determine the maximum possible consecutive teaching periods from config
    let maxConsecutiveAvailable = 0;
    let currentConsecutive = 0;

    for (const p of config.periods) {
      if (p.type === 'TEACHING') {
        currentConsecutive++;
        if (currentConsecutive > maxConsecutiveAvailable) {
          maxConsecutiveAvailable = currentConsecutive;
        }
      } else {
        currentConsecutive = 0; // Reset on break
      }
    }

    if (subjectData.periodsPerSession > maxConsecutiveAvailable) {
      throw new Error(`Lab session duration is impossible. Subject requires ${subjectData.periodsPerSession} consecutive periods, but the maximum available in college config is ${maxConsecutiveAvailable}.`);
    }
  }

  /**
   * Create or update subject and safely generate its sessions
   */
  static async generateSessionsForSubject(subjectData, subjectId = null) {
    // 1. Pre-validation
    await this.validateSubject(subjectData);

    let subject;
    
    // 2. Save Subject
    if (subjectId) {
      subject = await Subject.findByIdAndUpdate(subjectId, subjectData, { returnDocument: 'after' });
      if (!subject) throw new Error("Subject not found");
      
      // Clear old sessions for safe regeneration
      await TeachingSession.deleteMany({ subjectId: subject._id });
    } else {
      subject = await Subject.create(subjectData);
    }

    // 3. Expand into individual sessions
    const numSessions = subject.requiredPeriodsPerWeek / subject.periodsPerSession;
    const sessions = [];

    for (let i = 1; i <= numSessions; i++) {
      sessions.push({
        subjectId: subject._id,
        divisionId: subject.divisionId,
        batchId: subject.batchId,
        sessionIndex: i,
        type: subject.type,
        durationPeriods: subject.periodsPerSession,
        requiredRoomType: subject.requiredRoomType,
        requiredCapacity: subject.requiredCapacity,
        equipment: subject.equipment,
        eligibleFacultyIds: subject.eligibleFacultyIds
      });
    }

    // 4. Bulk insert sessions
    const createdSessions = await TeachingSession.insertMany(sessions);

    return { subject, sessions: createdSessions };
  }
}

module.exports = SessionGenerationService;
