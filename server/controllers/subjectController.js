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
    if (error.statusCode === 409) {
      return sendError(res, 409, error.code || 'CONFLICT', error.message);
    }
    res.status(error.statusCode || 400).json({ message: error.message });
  }
};

exports.updateSubject = async (req, res) => {
  try {
    const result = await SessionGenerationService.generateSessionsForSubject(req.body, req.params.id);
    res.status(200).json(result);
  } catch (error) {
    if (error.statusCode === 409) {
      return sendError(res, 409, error.code || 'CONFLICT', error.message);
    }
    res.status(error.statusCode || 400).json({ message: error.message });
  }
};

exports.deleteSubject = async (req, res) => {
  try {
    const existing = await Subject.findById(req.params.id);
    if (!existing) return sendError(res, 404, 'NOT_FOUND', 'Subject not found');

    const lockedRefs = await SessionGenerationService.findReferencingPublishedTimetables(existing._id);
    if (lockedRefs.length > 0) {
      return sendError(
        res,
        409,
        'SUBJECT_IN_PUBLISHED_TIMETABLE',
        `Cannot delete subject ${existing.name}: its sessions are used in a ${lockedRefs[0].status} timetable (v${lockedRefs[0].version}).`
      );
    }

    await Subject.findByIdAndUpdate(req.params.id, { isActive: false }, { returnDocument: 'after' });
    await TeachingSession.deleteMany({ subjectId: existing._id });
    res.json({ success: true, message: 'Subject deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
