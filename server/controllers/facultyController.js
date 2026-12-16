const { Faculty, FacultyAvailability, FacultyLeave } = require('../models/Faculty');
const CollegeConfig = require('../models/CollegeConfig');

// --- Faculty CRUD ---
exports.getFaculties = async (req, res) => {
  try {
    const faculties = await Faculty.find({ isActive: true }).populate('departmentId');
    res.json(faculties);
  } catch (error) { res.status(500).json({ message: error.message }); }
};

exports.createFaculty = async (req, res) => {
  try {
    const faculty = await Faculty.create(req.body);
    // Initialize empty availability
    await FacultyAvailability.create({ facultyId: faculty._id, schedule: [] });
    res.status(201).json(faculty);
  } catch (error) { res.status(400).json({ message: error.message }); }
};

exports.updateFaculty = async (req, res) => {
  try {
    const faculty = await Faculty.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after' });
    if (!faculty) return res.status(404).json({ message: 'Faculty not found' });
    res.json(faculty);
  } catch (error) { res.status(400).json({ message: error.message }); }
};

// --- Faculty Availability ---
exports.getAvailability = async (req, res) => {
  try {
    const avail = await FacultyAvailability.findOne({ facultyId: req.params.id });
    if (!avail) return res.status(404).json({ message: 'Availability not found' });
    res.json(avail);
  } catch (error) { res.status(500).json({ message: error.message }); }
};

exports.updateAvailability = async (req, res) => {
  try {
    const { schedule } = req.body; // Array of { day, availablePeriods }
    const avail = await FacultyAvailability.findOneAndUpdate(
      { facultyId: req.params.id },
      { schedule },
      { returnDocument: 'after', upsert: true }
    );
    res.json(avail);
  } catch (error) { res.status(400).json({ message: error.message }); }
};

// --- Faculty Leave ---
exports.getLeaves = async (req, res) => {
  try {
    const leaves = await FacultyLeave.find({ facultyId: req.params.id }).sort({ date: 1 });
    res.json(leaves);
  } catch (error) { res.status(500).json({ message: error.message }); }
};

exports.createLeave = async (req, res) => {
  try {
    const { date, type, fromPeriod, toPeriod, reason } = req.body;
    
    // Validation: Partial leave requires from/to
    if (type === 'PARTIAL' && (!fromPeriod || !toPeriod)) {
      return res.status(400).json({ message: 'Partial leave requires fromPeriod and toPeriod' });
    }

    const leave = await FacultyLeave.create({
      facultyId: req.params.id,
      date,
      type,
      fromPeriod,
      toPeriod,
      reason
    });
    res.status(201).json(leave);
  } catch (error) { res.status(400).json({ message: error.message }); }
};
