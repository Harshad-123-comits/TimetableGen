const resourceCompatibilityService = require('../services/resourceCompatibilityService');
const { TeachingSession } = require('../models/Subject');

exports.checkFeasibility = async (req, res) => {
  try {
    const { sessionId } = req.body;
    
    // We can also accept raw requirements in the body if we are validating before saving
    let requirements = req.body.requirements;
    
    if (sessionId && !requirements) {
      const session = await TeachingSession.findById(sessionId);
      if (!session) {
        return res.status(404).json({ message: 'Session not found' });
      }
      requirements = session;
    }
    
    if (!requirements) {
      return res.status(400).json({ message: 'Must provide either sessionId or requirements object' });
    }

    const { day, periodId } = req.body; // optional specific slot check

    const eligibleResources = await resourceCompatibilityService.findEligibleResources(requirements, day, periodId);
    
    const compatibleCount = eligibleResources.filter(r => r.compatible).length;
    
    res.json({
      feasible: compatibleCount > 0,
      compatibleCount,
      diagnostics: eligibleResources
    });
    
  } catch (error) {
    res.status(500).json({ message: 'Error checking resource feasibility', error: error.message });
  }
};
