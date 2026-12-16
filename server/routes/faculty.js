const express = require('express');
const router = express.Router();
const { 
  getFaculties, createFaculty, updateFaculty,
  getAvailability, updateAvailability,
  getLeaves, createLeave
} = require('../controllers/facultyController');
// Import auth middleware
// const { protect, authorize } = require('../middleware/authMiddleware'); 
// Using basic route setup. Real system will add: router.use(protect); router.use(authorize('ADMIN', 'HOD'));

router.get('/', getFaculties);
router.post('/', createFaculty);
router.put('/:id', updateFaculty);

router.get('/:id/availability', getAvailability);
router.put('/:id/availability', updateAvailability);

router.get('/:id/leave', getLeaves);
router.post('/:id/leave', createLeave);

module.exports = router;
