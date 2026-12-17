const Constraint = require('../models/Constraint');
const { TeachingSession } = require('../models/Subject');
const { registry, isSolverSupported } = require('../services/constraintRegistry');
const constraintValidationService = require('../services/constraintValidationService');
const constraintConflictAnalyzer = require('../services/constraintConflictAnalyzer');
const geminiConstraintService = require('../services/geminiConstraintService');
const { findWithOptionalPagination } = require('../utils/pagination');

// --- Registry ---

exports.getRegistry = (req, res) => {
  res.json(registry);
};

// --- AI Constraints ---

exports.parseAIConstraint = async (req, res) => {
  try {
    const { naturalLanguage } = req.body;
    if (!naturalLanguage) return res.status(400).json({ message: 'Missing naturalLanguage input' });
    
    const result = await geminiConstraintService.parseConstraint(naturalLanguage);
    res.json(result);
  } catch (error) {
    res.status(500).json({ message: 'Error parsing with AI', error: error.message });
  }
};

// --- CRUD ---

exports.createConstraint = async (req, res) => {
  try {
    // Basic validation
    await constraintValidationService.validate(req.body);

    const def = registry[req.body.code];
    const constraintData = {
      ...req.body,
      name: (req.body.name && String(req.body.name).trim()) || def?.name || req.body.code,
      target: req.body.scope === 'COLLEGE' ? {} : (req.body.target || {}),
      status: req.body.source === 'GEMINI' ? 'PENDING_REVIEW' : (req.body.status || 'ACTIVE'),
    };

    const constraint = new Constraint(constraintData);
    await constraint.save();
    res.status(201).json(constraint);
  } catch (error) {
    res.status(400).json({ message: error.message || 'Validation failed', error: error.message });
  }
};

exports.getAllConstraints = async (req, res) => {
  try {
    const constraints = await findWithOptionalPagination(Constraint, {}, req, { sort: { createdAt: -1 } });
    res.json(constraints);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching constraints', error: error.message });
  }
};

exports.updateConstraint = async (req, res) => {
  try {
    // Basic validation
    await constraintValidationService.validate(req.body);
    
    const constraint = await Constraint.findByIdAndUpdate(
      req.params.id,
      {
        ...req.body,
        ...(req.body.scope === 'COLLEGE' ? { target: {} } : {}),
      },
      { returnDocument: 'after' }
    );
    if (!constraint) return res.status(404).json({ message: 'Not found' });
    res.json(constraint);
  } catch (error) {
    res.status(400).json({ message: error.message || 'Validation failed', error: error.message });
  }
};

exports.deleteConstraint = async (req, res) => {
  try {
    await Constraint.findByIdAndDelete(req.params.id);
    res.json({ message: 'Deleted' });
  } catch (error) {
    res.status(500).json({ message: 'Error deleting', error: error.message });
  }
};

exports.updateStatus = async (req, res) => {
  try {
    const { status } = req.body;
    const constraint = await Constraint.findByIdAndUpdate(req.params.id, { status }, { returnDocument: 'after' });
    if (!constraint) return res.status(404).json({ message: 'Not found' });
    res.json(constraint);
  } catch (error) {
    res.status(400).json({ message: 'Error updating status', error: error.message });
  }
};

exports.analyzeConflicts = async (req, res) => {
  try {
    const constraints = await Constraint.find({ status: 'ACTIVE' }).lean();
    const result = constraintConflictAnalyzer.analyze(constraints);
    res.json(result);
  } catch (error) {
    res.status(500).json({ message: 'Error analyzing conflicts', error: error.message });
  }
};

exports.previewConstraintImpact = async (req, res) => {
  try {
    const candidate = req.body?.candidateConstraint || req.body;
    if (!candidate || !candidate.code) {
      return res.status(400).json({ message: 'candidateConstraint with code is required' });
    }

    const type = candidate.type || 'HARD';
    const supportedBySolver = isSolverSupported(candidate.code, type);
    const active = await Constraint.find({ status: 'ACTIVE', enabled: true }).lean();
    const combined = [...active, { ...candidate, enabled: true }];
    const conflictResult = constraintConflictAnalyzer.analyze(combined);

    let affectedSessionCount = 0;
    if (candidate.scope === 'FACULTY' && candidate.target?.facultyId) {
      affectedSessionCount = await TeachingSession.countDocuments({
        eligibleFacultyIds: candidate.target.facultyId,
      });
    } else if (candidate.scope === 'DIVISION' && candidate.target?.divisionId) {
      affectedSessionCount = await TeachingSession.countDocuments({
        divisionId: candidate.target.divisionId,
      });
    } else if (candidate.scope === 'SUBJECT' && candidate.target?.subjectId) {
      affectedSessionCount = await TeachingSession.countDocuments({
        subjectId: candidate.target.subjectId,
      });
    } else {
      affectedSessionCount = await TeachingSession.countDocuments({});
    }

    const def = registry[candidate.code];
    const humanSummary = `${def?.name || candidate.code} (${type}, scope: ${candidate.scope || 'COLLEGE'})`;

    return res.json({
      supportedBySolver,
      hasConflicts: conflictResult.hasConflicts,
      conflicts: conflictResult.conflicts,
      affectedSessionCount,
      humanSummary,
    });
  } catch (error) {
    return res.status(500).json({ message: 'Error previewing constraint impact', error: error.message });
  }
};
