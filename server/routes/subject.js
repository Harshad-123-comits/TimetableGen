const express = require('express');
const router = express.Router();
const { getSubjects, createSubject, updateSubject, getSessions } = require('../controllers/subjectController');

router.get('/', getSubjects);
router.post('/', createSubject);
router.put('/:id', updateSubject);
router.get('/sessions', getSessions);

module.exports = router;
