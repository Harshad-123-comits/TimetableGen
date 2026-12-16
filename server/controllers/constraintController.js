const Constraint = require('../models/Constraint');
const { registry, getConstraintDefinition } = require('../services/constraintRegistry');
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
    
    const constraintData = {
      ...req.body,
      status: req.body.source === 'GEMINI' ? 'PENDING_REVIEW' : 'ACTIVE'
    };
    
    const constraint = new Constraint(constraintData);
    await constraint.save();
    res.status(201).json(constraint);
  } catch (error) {
    res.status(400).json({ message: 'Validation failed', error: error.message });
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
    
    const constraint = await Constraint.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after' });
    if (!constraint) return res.status(404).json({ message: 'Not found' });
    res.json(constraint);
  } catch (error) {
    res.status(400).json({ message: 'Validation failed', error: error.message });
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
