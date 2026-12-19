const express = require('express');
const router = express.Router();
const { getSubjects, createSubject, updateSubject, deleteSubject, getSessions } = require('../controllers/subjectController');
const { protect, authorize } = require('../middleware/authMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const { validateObjectId } = require('../middleware/validateObjectId');
const { subjectCreateSchema, subjectUpdateSchema } = require('../utils/schemas');

router.param('id', validateObjectId('id'));

router.get('/', protect, getSubjects);
router.post('/', protect, authorize('ADMIN'), validate(subjectCreateSchema), createSubject);
router.put('/:id', protect, authorize('ADMIN'), validate(subjectUpdateSchema), updateSubject);
router.delete('/:id', protect, authorize('ADMIN'), deleteSubject);
router.get('/sessions', protect, getSessions);

module.exports = router;
