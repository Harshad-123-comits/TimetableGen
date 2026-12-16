const express = require('express');
const router = express.Router();
const {
  getAcademicYears,
  createAcademicYear,
  updateAcademicYear,
  deleteAcademicYear,
  getSemesters,
  createSemester,
  updateSemester,
  deleteSemester,
  getDepartments,
  createDepartment,
  updateDepartment,
  deleteDepartment,
  getDivisions,
  createDivision,
  updateDivision,
  deleteDivision,
  getBatches,
  createBatch,
  updateBatch,
  deleteBatch,
} = require('../controllers/academicController');
const { protect, authorize } = require('../middleware/authMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const {
  academicYearCreateSchema,
  academicYearUpdateSchema,
  semesterCreateSchema,
  semesterUpdateSchema,
  departmentCreateSchema,
  departmentUpdateSchema,
  divisionCreateSchema,
  divisionUpdateSchema,
  batchCreateSchema,
  batchUpdateSchema,
} = require('../utils/schemas');

router.get('/years', protect, getAcademicYears);
router.post('/years', protect, authorize('ADMIN', 'HOD'), validate(academicYearCreateSchema), createAcademicYear);
router.put('/years/:id', protect, authorize('ADMIN', 'HOD'), validate(academicYearUpdateSchema), updateAcademicYear);
router.delete('/years/:id', protect, authorize('ADMIN', 'HOD'), deleteAcademicYear);

router.get('/semesters', protect, getSemesters);
router.post('/semesters', protect, authorize('ADMIN', 'HOD'), validate(semesterCreateSchema), createSemester);
router.put('/semesters/:id', protect, authorize('ADMIN', 'HOD'), validate(semesterUpdateSchema), updateSemester);
router.delete('/semesters/:id', protect, authorize('ADMIN', 'HOD'), deleteSemester);

router.get('/departments', protect, getDepartments);
router.post('/departments', protect, authorize('ADMIN', 'HOD'), validate(departmentCreateSchema), createDepartment);
router.put('/departments/:id', protect, authorize('ADMIN', 'HOD'), validate(departmentUpdateSchema), updateDepartment);
router.delete('/departments/:id', protect, authorize('ADMIN', 'HOD'), deleteDepartment);

router.get('/divisions', protect, getDivisions);
router.post('/divisions', protect, authorize('ADMIN', 'HOD'), validate(divisionCreateSchema), createDivision);
router.put('/divisions/:id', protect, authorize('ADMIN', 'HOD'), validate(divisionUpdateSchema), updateDivision);
router.delete('/divisions/:id', protect, authorize('ADMIN', 'HOD'), deleteDivision);

router.get('/batches', protect, getBatches);
router.post('/batches', protect, authorize('ADMIN', 'HOD'), validate(batchCreateSchema), createBatch);
router.put('/batches/:id', protect, authorize('ADMIN', 'HOD'), validate(batchUpdateSchema), updateBatch);
router.delete('/batches/:id', protect, authorize('ADMIN', 'HOD'), deleteBatch);

module.exports = router;
