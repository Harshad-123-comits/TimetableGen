const express = require('express');
const router = express.Router();
const {
  getAcademicYears,
  createAcademicYear,
  getSemesters,
  createSemester,
  getDepartments,
  createDepartment,
  getDivisions,
  createDivision,
  getBatches,
  createBatch,
} = require('../controllers/academicController');
const { protect, authorize } = require('../middleware/authMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const {
  academicYearCreateSchema,
  semesterCreateSchema,
  departmentCreateSchema,
  divisionCreateSchema,
  batchCreateSchema,
} = require('../utils/schemas');

router.get('/years', protect, getAcademicYears);
router.post('/years', protect, authorize('ADMIN', 'HOD'), validate(academicYearCreateSchema), createAcademicYear);

router.get('/semesters', protect, getSemesters);
router.post('/semesters', protect, authorize('ADMIN', 'HOD'), validate(semesterCreateSchema), createSemester);

router.get('/departments', protect, getDepartments);
router.post('/departments', protect, authorize('ADMIN', 'HOD'), validate(departmentCreateSchema), createDepartment);

router.get('/divisions', protect, getDivisions);
router.post('/divisions', protect, authorize('ADMIN', 'HOD'), validate(divisionCreateSchema), createDivision);

router.get('/batches', protect, getBatches);
router.post('/batches', protect, authorize('ADMIN', 'HOD'), validate(batchCreateSchema), createBatch);

module.exports = router;
