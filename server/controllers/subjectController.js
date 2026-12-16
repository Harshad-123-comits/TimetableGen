const { Subject, TeachingSession } = require('../models/Subject');
const SessionGenerationService = require('../services/sessionService');
const { sendError } = require('../middleware/errorMiddleware');

exports.getSubjects = async (req, res) => {
  try {
    const filter = { isActive: true };
    const departmentId = req.query.department || req.query.departmentId;
    const semesterId = req.query.semester || req.query.semesterId;
    const divisionId = req.query.division || req.query.divisionId;
    if (departmentId) filter.departmentId = departmentId;
    if (semesterId) filter.semesterId = semesterId;
    if (divisionId) filter.divisionId = divisionId;

    const subjects = await Subject.find(filter)
      .populate('departmentId')
      .populate('semesterId')
      .populate('divisionId')
      .populate('batchId')
      .populate('eligibleFacultyIds', 'name employeeId')
      .lean();
    res.json(subjects);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.getSessions = async (req, res) => {
  try {
    const filters = {};
    if (req.query.subjectId) filters.subjectId = req.query.subjectId;
    if (req.query.divisionId || req.query.division) {
      filters.divisionId = req.query.divisionId || req.query.division;
    }

    const sessions = await TeachingSession.find(filters)
      .populate('subjectId', 'name code type')
      .populate('eligibleFacultyIds', 'name')
      .lean();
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

exports.deleteSubject = async (req, res) => {
  try {
    const subject = await Subject.findByIdAndUpdate(
      req.params.id,
      { isActive: false },
      { returnDocument: 'after' }
    );
    if (!subject) return sendError(res, 404, 'NOT_FOUND', 'Subject not found');
    await TeachingSession.deleteMany({ subjectId: subject._id });
    res.json({ success: true, message: 'Subject deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
