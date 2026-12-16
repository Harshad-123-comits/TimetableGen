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
router.post('/ai/parse', protect, expensiveLimiter, authorize('ADMIN', 'HOD'), validate(aiParseSchema), constraintController.parseAIConstraint);
router.post('/analyze-conflicts', protect, authorize('ADMIN', 'HOD'), constraintController.analyzeConflicts);
router.post('/preview-impact', protect, authorize('ADMIN', 'HOD'), constraintController.previewConstraintImpact);

// CRUD
router.get('/', protect, authorize('ADMIN', 'HOD'), constraintController.getAllConstraints);
router.post('/', protect, authorize('ADMIN', 'HOD'), validate(constraintCreateSchema), constraintController.createConstraint);
router.put('/:id', protect, authorize('ADMIN', 'HOD'), validate(constraintUpdateSchema), constraintController.updateConstraint);
router.delete('/:id', protect, authorize('ADMIN', 'HOD'), constraintController.deleteConstraint);
router.patch('/:id/status', protect, authorize('ADMIN', 'HOD'), validate(constraintStatusSchema), constraintController.updateStatus);

module.exports = router;
