const { Subject, TeachingSession } = require('../models/Subject');
const SessionGenerationService = require('../services/sessionService');

exports.getSubjects = async (req, res) => {
  try {
    const subjects = await Subject.find({ isActive: true })
      .populate('departmentId')
      .populate('semesterId')
      .populate('divisionId')
      .populate('batchId')
      .populate('eligibleFacultyIds', 'name employeeId');
    res.json(subjects);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.getSessions = async (req, res) => {
  try {
    // Optionally filter by division, batch, subject
    const filters = {};
    if (req.query.subjectId) filters.subjectId = req.query.subjectId;
    if (req.query.divisionId) filters.divisionId = req.query.divisionId;
    
    const sessions = await TeachingSession.find(filters)
      .populate('subjectId', 'name code type')
      .populate('eligibleFacultyIds', 'name');
    res.json(sessions);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.createSubject = async (req, res) => {
  try {
    const result = await SessionGenerationService.generateSessionsForSubject(req.body);
    res.status(201).json(result);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.updateSubject = async (req, res) => {
  try {
    const result = await SessionGenerationService.generateSessionsForSubject(req.body, req.params.id);
    res.status(200).json(result);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};
