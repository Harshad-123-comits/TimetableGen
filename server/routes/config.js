const express = require('express');
const router = express.Router();
const { getCollegeConfig, updateCollegeConfig } = require('../controllers/configController');

router.get('/', getCollegeConfig);
router.put('/', updateCollegeConfig);

module.exports = router;
