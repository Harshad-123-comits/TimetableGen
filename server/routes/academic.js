const express = require('express');
const router = express.Router();
const { 
  getAcademicYears, createAcademicYear,
  getSemesters, createSemester,
  getDepartments, createDepartment,
  getDivisions, createDivision,
  getBatches, createBatch
} = require('../controllers/academicController');

router.get('/years', getAcademicYears);
router.post('/years', createAcademicYear);

router.get('/semesters', getSemesters);
router.post('/semesters', createSemester);

router.get('/departments', getDepartments);
router.post('/departments', createDepartment);

router.get('/divisions', getDivisions);
router.post('/divisions', createDivision);

router.get('/batches', getBatches);
router.post('/batches', createBatch);

module.exports = router;
