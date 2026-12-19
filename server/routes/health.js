const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { checkSolverHealth } = require('../config/python');
const solverQueue = require('../services/solverQueue');
const { getAiHealthStatus } = require('../services/geminiConfig');
const logger = require('../utils/logger');

router.get('/', async (req, res) => {
  const dbStatus = mongoose.connection.readyState === 1 ? 'connected' : 'disconnected';
  const solver = await checkSolverHealth();
  const queue = solverQueue.getStats();
  const ai = getAiHealthStatus();
  const log = req.log || logger;

  if (dbStatus !== 'connected' || !solver.available) {
    log.warn({ dbStatus, solver }, 'Health check degraded');
    return res.status(503).json({
      status: 'error',
      database: dbStatus,
      solver: solver.available ? 'available' : 'unavailable',
      solverReason: solver.reason,
      queue,
      ai,
    });
  }

  return res.json({
    status: 'ok',
    database: dbStatus,
    solver: 'available',
    queue,
    ai,
  });
});

module.exports = router;
