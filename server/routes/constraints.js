const express = require('express');
const router = express.Router();
const constraintController = require('../controllers/constraintController');
const { protect, authorize } = require('../middleware/authMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const { expensiveLimiter } = require('../middleware/rateLimitMiddleware');
const {
  constraintCreateSchema,
  constraintUpdateSchema,
  constraintStatusSchema,
  aiParseSchema,
} = require('../utils/schemas');

// Registry
router.get('/registry', protect, constraintController.getRegistry);

// AI
router.post('/ai/parse', protect, expensiveLimiter, authorize('ADMIN'), validate(aiParseSchema), constraintController.parseAIConstraint);
router.post('/analyze-conflicts', protect, authorize('ADMIN'), constraintController.analyzeConflicts);
router.post('/preview-impact', protect, authorize('ADMIN'), constraintController.previewConstraintImpact);

// CRUD
router.get('/', protect, authorize('ADMIN'), constraintController.getAllConstraints);
router.post('/', protect, authorize('ADMIN'), validate(constraintCreateSchema), constraintController.createConstraint);
router.put('/:id', protect, authorize('ADMIN'), validate(constraintUpdateSchema), constraintController.updateConstraint);
router.delete('/:id', protect, authorize('ADMIN'), constraintController.deleteConstraint);
router.patch('/:id/status', protect, authorize('ADMIN'), validate(constraintStatusSchema), constraintController.updateStatus);

module.exports = router;
