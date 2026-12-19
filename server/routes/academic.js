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
const { validateObjectId } = require('../middleware/validateObjectId');

router.param('id', validateObjectId('id'));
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
router.post('/years', protect, authorize('ADMIN'), validate(academicYearCreateSchema), createAcademicYear);
router.put('/years/:id', protect, authorize('ADMIN'), validate(academicYearUpdateSchema), updateAcademicYear);
router.delete('/years/:id', protect, authorize('ADMIN'), deleteAcademicYear);

router.get('/semesters', protect, getSemesters);
router.post('/semesters', protect, authorize('ADMIN'), validate(semesterCreateSchema), createSemester);
router.put('/semesters/:id', protect, authorize('ADMIN'), validate(semesterUpdateSchema), updateSemester);
router.delete('/semesters/:id', protect, authorize('ADMIN'), deleteSemester);

router.get('/departments', protect, getDepartments);
router.post('/departments', protect, authorize('ADMIN'), validate(departmentCreateSchema), createDepartment);
router.put('/departments/:id', protect, authorize('ADMIN'), validate(departmentUpdateSchema), updateDepartment);
router.delete('/departments/:id', protect, authorize('ADMIN'), deleteDepartment);

router.get('/divisions', protect, getDivisions);
router.post('/divisions', protect, authorize('ADMIN'), validate(divisionCreateSchema), createDivision);
router.put('/divisions/:id', protect, authorize('ADMIN'), validate(divisionUpdateSchema), updateDivision);
router.delete('/divisions/:id', protect, authorize('ADMIN'), deleteDivision);

router.get('/batches', protect, getBatches);
router.post('/batches', protect, authorize('ADMIN'), validate(batchCreateSchema), createBatch);
router.put('/batches/:id', protect, authorize('ADMIN'), validate(batchUpdateSchema), updateBatch);
router.delete('/batches/:id', protect, authorize('ADMIN'), deleteBatch);

module.exports = router;
