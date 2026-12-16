const express = require('express');
const router = express.Router();
const resourceValidationController = require('../controllers/resourceValidationController');

router.post('/check-feasibility', resourceValidationController.checkFeasibility);

module.exports = router;
