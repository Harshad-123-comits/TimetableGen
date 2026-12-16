const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');

router.get('/', async (req, res) => {
  const dbStatus = mongoose.connection.readyState === 1 ? 'connected' : 'disconnected';
  
  if (dbStatus !== 'connected') {
    return res.status(503).json({
      status: 'error',
      database: dbStatus
    });
  }

  res.json({
    status: 'ok',
    database: dbStatus,
    scheduler: 'available' // Assumes scheduler service exists/is reachable, could be enhanced
  });
});

module.exports = router;
