const mongoose = require('mongoose');

const AcademicYearSchema = new mongoose.Schema({
  name: { type: String, required: true }, // e.g., '2026-27'
  startDate: { type: Date },
  endDate: { type: Date },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

const SemesterSchema = new mongoose.Schema({
  name: { type: String, required: true }, // e.g., 'Odd Semester', 'Semester 5'
  academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicYear', required: true },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

const DepartmentSchema = new mongoose.Schema({
  name: { type: String, required: true }, // e.g., 'AIML', 'CSE'
  code: { type: String, required: true, unique: true },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

const DivisionSchema = new mongoose.Schema({
  name: { type: String, required: true }, // e.g., 'Division A'
  year: { type: String, trim: true }, // e.g., '1st Year', '2nd Year', '3rd Year', '4th Year'
  departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
  semesterId: { type: mongoose.Schema.Types.ObjectId, ref: 'Semester', required: true },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

const BatchSchema = new mongoose.Schema({
  name: { type: String, required: true }, // e.g., 'Batch A1'
  divisionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Division', required: true },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = {
  AcademicYear: mongoose.model('AcademicYear', AcademicYearSchema),
  Semester: mongoose.model('Semester', SemesterSchema),
  Department: mongoose.model('Department', DepartmentSchema),
  Division: mongoose.model('Division', DivisionSchema),
  Batch: mongoose.model('Batch', BatchSchema)
};
