const express = require('express');
const router = express.Router();
const { getSubjects, createSubject, updateSubject, deleteSubject, getSessions } = require('../controllers/subjectController');
const { protect, authorize } = require('../middleware/authMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const { subjectCreateSchema, subjectUpdateSchema } = require('../utils/schemas');

router.get('/', protect, getSubjects);
router.post('/', protect, authorize('ADMIN', 'HOD'), validate(subjectCreateSchema), createSubject);
router.put('/:id', protect, authorize('ADMIN', 'HOD'), validate(subjectUpdateSchema), updateSubject);
router.delete('/:id', protect, authorize('ADMIN', 'HOD'), deleteSubject);
router.get('/sessions', protect, getSessions);

module.exports = router;
