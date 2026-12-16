const { AcademicYear, Semester, Department, Division, Batch } = require('../models/AcademicHierarchy');
const { Faculty } = require('../models/Faculty');
const { Subject } = require('../models/Subject');
const { sendError } = require('../middleware/errorMiddleware');

// --- Departments ---
exports.getDepartments = async (_req, res) => {
  try {
    const depts = await Department.find({ isActive: true }).lean();
    res.json(depts);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.createDepartment = async (req, res) => {
  try {
    const dept = await Department.create(req.body);
    res.status(201).json(dept);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.updateDepartment = async (req, res) => {
  try {
    const dept = await Department.findByIdAndUpdate(req.params.id, req.body, {
      returnDocument: 'after',
      runValidators: true,
    });
    if (!dept) return sendError(res, 404, 'NOT_FOUND', 'Department not found');
    res.json(dept);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.deleteDepartment = async (req, res) => {
  try {
    const [divCount, facCount, subCount] = await Promise.all([
      Division.countDocuments({ departmentId: req.params.id, isActive: true }),
      Faculty.countDocuments({ departmentId: req.params.id, isActive: true }),
      Subject.countDocuments({ departmentId: req.params.id, isActive: true }),
    ]);
    if (divCount > 0 || facCount > 0 || subCount > 0) {
      return sendError(
        res,
        409,
        'REFERENTIAL_INTEGRITY',
        'Cannot delete department while active divisions, faculty, or subjects reference it'
      );
    }
    const dept = await Department.findByIdAndUpdate(
      req.params.id,
      { isActive: false },
      { returnDocument: 'after' }
    );
    if (!dept) return sendError(res, 404, 'NOT_FOUND', 'Department not found');
    res.json({ success: true, message: 'Department deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// --- Semesters ---
exports.getSemesters = async (req, res) => {
  try {
    const filter = { isActive: true };
    const yearId = req.query.academicYear || req.query.academicYearId;
    if (yearId) filter.academicYearId = yearId;
    const sems = await Semester.find(filter).populate('academicYearId').lean();
    res.json(sems);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.createSemester = async (req, res) => {
  try {
    const sem = await Semester.create(req.body);
    res.status(201).json(sem);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.updateSemester = async (req, res) => {
  try {
    const sem = await Semester.findByIdAndUpdate(req.params.id, req.body, {
      returnDocument: 'after',
      runValidators: true,
    });
    if (!sem) return sendError(res, 404, 'NOT_FOUND', 'Semester not found');
    res.json(sem);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.deleteSemester = async (req, res) => {
  try {
    const [divCount, subCount] = await Promise.all([
      Division.countDocuments({ semesterId: req.params.id, isActive: true }),
      Subject.countDocuments({ semesterId: req.params.id, isActive: true }),
    ]);
    if (divCount > 0 || subCount > 0) {
      return sendError(
        res,
        409,
        'REFERENTIAL_INTEGRITY',
        'Cannot delete semester while active divisions or subjects reference it'
      );
    }
    const sem = await Semester.findByIdAndUpdate(
      req.params.id,
      { isActive: false },
      { returnDocument: 'after' }
    );
    if (!sem) return sendError(res, 404, 'NOT_FOUND', 'Semester not found');
    res.json({ success: true, message: 'Semester deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// --- Divisions ---
exports.getDivisions = async (req, res) => {
  try {
    const filter = { isActive: true };
    const departmentId = req.query.department || req.query.departmentId;
    const semesterId = req.query.semester || req.query.semesterId;
    if (departmentId) filter.departmentId = departmentId;
    if (semesterId) filter.semesterId = semesterId;
    const divs = await Division.find(filter)
      .populate('departmentId')
      .populate('semesterId')
      .lean();
    res.json(divs);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.createDivision = async (req, res) => {
  try {
    const div = await Division.create(req.body);
    res.status(201).json(div);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.updateDivision = async (req, res) => {
  try {
    const div = await Division.findByIdAndUpdate(req.params.id, req.body, {
      returnDocument: 'after',
      runValidators: true,
    });
    if (!div) return sendError(res, 404, 'NOT_FOUND', 'Division not found');
    res.json(div);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.deleteDivision = async (req, res) => {
  try {
    const [batchCount, subCount] = await Promise.all([
      Batch.countDocuments({ divisionId: req.params.id, isActive: true }),
      Subject.countDocuments({ divisionId: req.params.id, isActive: true }),
    ]);
    if (batchCount > 0 || subCount > 0) {
      return sendError(
        res,
        409,
        'REFERENTIAL_INTEGRITY',
        'Cannot delete division while active batches or subjects reference it'
      );
    }
    const div = await Division.findByIdAndUpdate(
      req.params.id,
      { isActive: false },
      { returnDocument: 'after' }
    );
    if (!div) return sendError(res, 404, 'NOT_FOUND', 'Division not found');
    res.json({ success: true, message: 'Division deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// --- Batches ---
exports.getBatches = async (req, res) => {
  try {
    const filter = { isActive: true };
    const divisionId = req.query.division || req.query.divisionId;
    if (divisionId) filter.divisionId = divisionId;
    const batches = await Batch.find(filter).populate('divisionId').lean();
    res.json(batches);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.createBatch = async (req, res) => {
  try {
    const batch = await Batch.create(req.body);
    res.status(201).json(batch);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.updateBatch = async (req, res) => {
  try {
    const batch = await Batch.findByIdAndUpdate(req.params.id, req.body, {
      returnDocument: 'after',
      runValidators: true,
    });
    if (!batch) return sendError(res, 404, 'NOT_FOUND', 'Batch not found');
    res.json(batch);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.deleteBatch = async (req, res) => {
  try {
    const subCount = await Subject.countDocuments({ batchId: req.params.id, isActive: true });
    if (subCount > 0) {
      return sendError(
        res,
        409,
        'REFERENTIAL_INTEGRITY',
        'Cannot delete batch while active subjects reference it'
      );
    }
    const batch = await Batch.findByIdAndUpdate(
      req.params.id,
      { isActive: false },
      { returnDocument: 'after' }
    );
    if (!batch) return sendError(res, 404, 'NOT_FOUND', 'Batch not found');
    res.json({ success: true, message: 'Batch deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// --- Academic Years ---
exports.getAcademicYears = async (_req, res) => {
  try {
    const years = await AcademicYear.find({ isActive: true }).lean();
    res.json(years);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.createAcademicYear = async (req, res) => {
  try {
    const year = await AcademicYear.create(req.body);
    res.status(201).json(year);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.updateAcademicYear = async (req, res) => {
  try {
    const year = await AcademicYear.findByIdAndUpdate(req.params.id, req.body, {
      returnDocument: 'after',
      runValidators: true,
    });
    if (!year) return sendError(res, 404, 'NOT_FOUND', 'Academic year not found');
    res.json(year);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.deleteAcademicYear = async (req, res) => {
  try {
    const semCount = await Semester.countDocuments({ academicYearId: req.params.id, isActive: true });
    if (semCount > 0) {
      return sendError(
        res,
        409,
        'REFERENTIAL_INTEGRITY',
        'Cannot delete academic year while active semesters reference it'
      );
    }
    const year = await AcademicYear.findByIdAndUpdate(
      req.params.id,
      { isActive: false },
      { returnDocument: 'after' }
    );
    if (!year) return sendError(res, 404, 'NOT_FOUND', 'Academic year not found');
    res.json({ success: true, message: 'Academic year deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
