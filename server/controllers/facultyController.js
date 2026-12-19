const { Faculty, FacultyAvailability, FacultyLeave } = require('../models/Faculty');
const { sendError } = require('../middleware/errorMiddleware');
const { findWithOptionalPagination } = require('../utils/pagination');
const { formatDateInTimeZone } = require('../utils/timezone');

const isOwnFaculty = (req, facultyId) => {
  if (!req.user || req.user.role !== 'FACULTY') return true;
  return Boolean(req.user.facultyId && req.user.facultyId.toString() === String(facultyId));
};

// --- Faculty CRUD ---
exports.getFaculties = async (req, res) => {
  try {
    const filter = { isActive: true };
    const departmentId = req.query.department || req.query.departmentId;
    if (departmentId) filter.departmentId = departmentId;
    if (req.user && req.user.role === 'FACULTY') {
      if (!req.user.facultyId) {
        return res.json([]);
      }
      filter._id = req.user.facultyId;
    }
    const result = await findWithOptionalPagination(Faculty, filter, req, {
      sort: { name: 1 },
      populate: ['departmentId'],
    });
    res.json(result);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.createFaculty = async (req, res) => {
  try {
    const faculty = await Faculty.create(req.body);
    await FacultyAvailability.create({ facultyId: faculty._id, schedule: [] });
    res.status(201).json(faculty);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.updateFaculty = async (req, res) => {
  try {
    const faculty = await Faculty.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after' });
    if (!faculty) return res.status(404).json({ message: 'Faculty not found' });
    res.json(faculty);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.deleteFaculty = async (req, res) => {
  try {
    const faculty = await Faculty.findByIdAndUpdate(
      req.params.id,
      { isActive: false },
      { returnDocument: 'after' }
    );
    if (!faculty) return sendError(res, 404, 'NOT_FOUND', 'Faculty not found');
    res.json({ success: true, message: 'Faculty deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// --- Faculty Availability ---
exports.getAvailability = async (req, res) => {
  try {
    if (!isOwnFaculty(req, req.params.id)) {
      return sendError(res, 403, 'FORBIDDEN', 'Faculty can only view their own availability');
    }
    const avail = await FacultyAvailability.findOne({ facultyId: req.params.id }).lean();
    if (!avail) return res.status(404).json({ message: 'Availability not found' });
    res.json(avail);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.updateAvailability = async (req, res) => {
  try {
    const { schedule } = req.body;
    const avail = await FacultyAvailability.findOneAndUpdate(
      { facultyId: req.params.id },
      { schedule },
      { returnDocument: 'after', upsert: true }
    );
    res.json(avail);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// --- Faculty Leave ---
exports.getLeaves = async (req, res) => {
  try {
    if (!isOwnFaculty(req, req.params.id)) {
      return sendError(res, 403, 'FORBIDDEN', 'Faculty can only view their own leaves');
    }
    const leaves = await FacultyLeave.find({ facultyId: req.params.id }).sort({ date: 1 }).lean();
    res.json(
      leaves.map((l) => ({
        ...l,
        dateYmd: formatDateInTimeZone(l.date),
      }))
    );
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.createLeave = async (req, res) => {
  try {
    const { date, type, fromPeriod, toPeriod, reason } = req.body;

    if (type === 'PARTIAL' && (!fromPeriod || !toPeriod)) {
      return res.status(400).json({ message: 'Partial leave requires fromPeriod and toPeriod' });
    }

    const leave = await FacultyLeave.create({
      facultyId: req.params.id,
      date,
      type,
      fromPeriod,
      toPeriod,
      reason,
    });
    res.status(201).json(leave);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};
