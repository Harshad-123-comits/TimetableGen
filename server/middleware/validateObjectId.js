const mongoose = require('mongoose');
const { sendError } = require('./errorMiddleware');

/**
 * Validates that route parameters (defaulting to ['id']) are valid MongoDB ObjectIds.
 */
function validateObjectId(...paramNames) {
  const names = paramNames.length > 0 ? paramNames : ['id'];
  return (req, res, next) => {
    for (const name of names) {
      const value = req.params?.[name];
      if (value !== undefined && value !== '' && !mongoose.isValidObjectId(value)) {
        return sendError(res, 400, 'INVALID_ID', `Invalid ID format for parameter: ${name}`);
      }
    }
    return next();
  };
}

/**
 * Validates that optional query parameters are valid MongoDB ObjectIds when provided.
 */
function validateObjectIdQuery(...queryKeys) {
  return (req, res, next) => {
    for (const key of queryKeys) {
      const value = req.query?.[key];
      if (value !== undefined && value !== '' && !mongoose.isValidObjectId(value)) {
        return sendError(res, 400, 'INVALID_ID', `Invalid ID format for query parameter: ${key}`);
      }
    }
    return next();
  };
}

module.exports = {
  validateObjectId,
  validateObjectIdQuery,
};
