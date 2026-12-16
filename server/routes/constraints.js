const express = require('express');
const router = express.Router();
const constraintController = require('../controllers/constraintController');

// Registry
router.get('/registry', constraintController.getRegistry);

// AI
router.post('/ai/parse', constraintController.parseAIConstraint);
router.post('/analyze-conflicts', constraintController.analyzeConflicts);

// CRUD
router.get('/', constraintController.getAllConstraints);
router.post('/', constraintController.createConstraint);
router.put('/:id', constraintController.updateConstraint);
router.delete('/:id', constraintController.deleteConstraint);
router.patch('/:id/status', constraintController.updateStatus);

module.exports = router;
