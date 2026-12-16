const express = require('express');
const router = express.Router();
const {
  getFaculties,
  createFaculty,
  updateFaculty,
  deleteFaculty,
  getAvailability,
  updateAvailability,
  getLeaves,
  createLeave,
} = require('../controllers/facultyController');
const { protect, authorize } = require('../middleware/authMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const {
  facultyCreateSchema,
  facultyUpdateSchema,
  facultyAvailabilitySchema,
  facultyLeaveSchema,
} = require('../utils/schemas');

router.get('/', protect, getFaculties);
router.post('/', protect, authorize('ADMIN', 'HOD'), validate(facultyCreateSchema), createFaculty);
router.put('/:id', protect, authorize('ADMIN', 'HOD'), validate(facultyUpdateSchema), updateFaculty);
router.delete('/:id', protect, authorize('ADMIN', 'HOD'), deleteFaculty);

router.get('/:id/availability', protect, getAvailability);
router.put('/:id/availability', protect, authorize('ADMIN', 'HOD'), validate(facultyAvailabilitySchema), updateAvailability);

router.get('/:id/leave', protect, getLeaves);
router.post('/:id/leave', protect, authorize('ADMIN', 'HOD'), validate(facultyLeaveSchema), createLeave);

module.exports = router;
