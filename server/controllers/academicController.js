const { AcademicYear, Semester, Department, Division, Batch } = require('../models/AcademicHierarchy');

// Departments
exports.getDepartments = async (req, res) => {
  try {
    const depts = await Department.find({ isActive: true });
    res.json(depts);
  } catch (error) { res.status(500).json({ message: error.message }); }
};

exports.createDepartment = async (req, res) => {
  try {
    const dept = await Department.create(req.body);
    res.status(201).json(dept);
  } catch (error) { res.status(400).json({ message: error.message }); }
};

// Semesters
exports.getSemesters = async (req, res) => {
  try {
    const sems = await Semester.find({ isActive: true }).populate('academicYearId');
    res.json(sems);
  } catch (error) { res.status(500).json({ message: error.message }); }
};

exports.createSemester = async (req, res) => {
  try {
    const sem = await Semester.create(req.body);
    res.status(201).json(sem);
  } catch (error) { res.status(400).json({ message: error.message }); }
};

// Divisions
exports.getDivisions = async (req, res) => {
  try {
    const divs = await Division.find({ isActive: true }).populate('departmentId').populate('semesterId');
    res.json(divs);
  } catch (error) { res.status(500).json({ message: error.message }); }
};

exports.createDivision = async (req, res) => {
  try {
    const div = await Division.create(req.body);
    res.status(201).json(div);
  } catch (error) { res.status(400).json({ message: error.message }); }
};

// Batches
exports.getBatches = async (req, res) => {
  try {
    const batches = await Batch.find({ isActive: true }).populate('divisionId');
    res.json(batches);
  } catch (error) { res.status(500).json({ message: error.message }); }
};

exports.createBatch = async (req, res) => {
  try {
    const batch = await Batch.create(req.body);
    res.status(201).json(batch);
  } catch (error) { res.status(400).json({ message: error.message }); }
};

// Academic Years
exports.getAcademicYears = async (req, res) => {
  try {
    const years = await AcademicYear.find({ isActive: true });
    res.json(years);
  } catch (error) { res.status(500).json({ message: error.message }); }
};

exports.createAcademicYear = async (req, res) => {
  try {
    const year = await AcademicYear.create(req.body);
    res.status(201).json(year);
  } catch (error) { res.status(400).json({ message: error.message }); }
};
