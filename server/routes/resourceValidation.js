const express = require('express');
const router = express.Router();
const resourceValidationController = require('../controllers/resourceValidationController');
const { protect, authorize } = require('../middleware/authMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const { checkFeasibilitySchema } = require('../utils/schemas');

router.post('/check-feasibility', protect, authorize('ADMIN'), validate(checkFeasibilitySchema), resourceValidationController.checkFeasibility);

module.exports = router;
