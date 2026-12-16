const crypto = require('crypto');
const logger = require('../utils/logger');

/**
 * Attaches a unique request ID and child logger to every incoming request.
 */
const requestIdMiddleware = (req, res, next) => {
  const incomingId = req.headers['x-request-id'];
  const requestId =
    typeof incomingId === 'string' && incomingId.trim()
      ? incomingId.trim().slice(0, 128)
      : crypto.randomUUID();

  req.id = requestId;
  req.log = logger.child({
    requestId,
    method: req.method,
    path: req.originalUrl,
  });
  res.setHeader('X-Request-Id', requestId);
  next();
};

module.exports = requestIdMiddleware;
