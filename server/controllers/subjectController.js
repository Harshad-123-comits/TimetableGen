const { Subject, TeachingSession } = require('../models/Subject');
const SessionGenerationService = require('../services/sessionService');
const { sendError } = require('../middleware/errorMiddleware');
const { findWithOptionalPagination } = require('../utils/pagination');

exports.getSubjects = async (req, res) => {
  try {
    const filter = { isActive: true };
    const departmentId = req.query.department || req.query.departmentId;
    const semesterId = req.query.semester || req.query.semesterId;
    const divisionId = req.query.division || req.query.divisionId;
    if (departmentId) filter.departmentId = departmentId;
    if (semesterId) filter.semesterId = semesterId;
    if (divisionId) filter.divisionId = divisionId;

    const subjects = await findWithOptionalPagination(Subject, filter, req, {
      sort: { name: 1 },
      populate: [
        'departmentId',
        'semesterId',
        'divisionId',
        'batchId',
        ['eligibleFacultyIds', 'name employeeId'],
      ],
    });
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

    const sessions = await findWithOptionalPagination(TeachingSession, filters, req, {
      sort: { sessionIndex: 1 },
      populate: [
        ['subjectId', 'name code type'],
        ['eligibleFacultyIds', 'name'],
      ],
    });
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
