const express = require('express');
const router = express.Router();
const { getCollegeConfig, updateCollegeConfig } = require('../controllers/configController');
const { protect, authorize } = require('../middleware/authMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const { configUpdateSchema } = require('../utils/schemas');

router.get('/', protect, getCollegeConfig);
router.put('/', protect, authorize('ADMIN', 'HOD'), validate(configUpdateSchema), updateCollegeConfig);
router.post('/initialize', protect, authorize('ADMIN', 'HOD'), validate(configUpdateSchema), updateCollegeConfig);

module.exports = router;
