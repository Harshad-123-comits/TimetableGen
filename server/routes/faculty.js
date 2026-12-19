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
const { validateObjectId } = require('../middleware/validateObjectId');
const {
  facultyCreateSchema,
  facultyUpdateSchema,
  facultyAvailabilitySchema,
  facultyLeaveSchema,
} = require('../utils/schemas');

router.param('id', validateObjectId('id'));

router.get('/', protect, getFaculties);
router.post('/', protect, authorize('ADMIN'), validate(facultyCreateSchema), createFaculty);
router.put('/:id', protect, authorize('ADMIN'), validate(facultyUpdateSchema), updateFaculty);
router.delete('/:id', protect, authorize('ADMIN'), deleteFaculty);

router.get('/:id/availability', protect, getAvailability);
router.put('/:id/availability', protect, authorize('ADMIN'), validate(facultyAvailabilitySchema), updateAvailability);

router.get('/:id/leave', protect, getLeaves);
router.post('/:id/leave', protect, authorize('ADMIN'), validate(facultyLeaveSchema), createLeave);

module.exports = router;
