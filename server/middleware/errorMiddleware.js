const logger = require('../utils/logger');

class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_SERVER_ERROR', details = undefined) {
    super(message);
    this.status = statusCode;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

const sendError = (res, statusCode, code, message, details = undefined) => {
  const payload = {
    success: false,
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
  };
  return res.status(statusCode).json(payload);
};

const errorHandler = (err, req, res, _next) => {
  const log = req.log || logger;
  const errName = err?.name || '';
  const errMsg = typeof err === 'string' ? err : err?.message || 'An unexpected error occurred.';

  if (err?.status === 404 || err?.statusCode === 404 || errName === 'NotFoundError') {
    log.warn({ err, statusCode: 404 }, 'Resource not found');
    return sendError(res, 404, 'NOT_FOUND', errMsg || 'Route not found.');
  }

  if (errName === 'ValidationError') {
    log.warn({ err, statusCode: 400 }, 'Mongoose validation error');
    return sendError(res, 400, 'VALIDATION_ERROR', errMsg, err.errors);
  }

  if (errName === 'CastError') {
    log.warn({ err, statusCode: 400 }, 'Invalid ID format');
    return sendError(res, 400, 'CAST_ERROR', 'Invalid ID format');
  }

  if (err?.code === 11000) {
    log.warn({ err, statusCode: 409 }, 'Duplicate key error');
    return sendError(res, 409, 'DUPLICATE_KEY', 'A record with that unique value already exists.', err.keyValue);
  }

  if (errName === 'MulterError' || errMsg === 'Unsupported file type') {
    log.warn({ err, statusCode: 400 }, 'File upload error');
    return sendError(res, 400, 'UPLOAD_ERROR', errMsg);
  }

  const explicitStatus = err?.statusCode || err?.status;
  const resStatus = res.statusCode && res.statusCode !== 200 ? res.statusCode : 500;
  const statusCode = explicitStatus || resStatus;

  if (statusCode >= 500) {
    log.error({ err, statusCode }, 'Unhandled server error');
  } else {
    log.warn({ err, statusCode }, 'Request error');
  }

  const clientMessage =
    statusCode >= 500 && process.env.NODE_ENV === 'production'
      ? 'An unexpected error occurred.'
      : errMsg;

  return sendError(
    res,
    statusCode,
    err?.code || (statusCode >= 500 ? 'INTERNAL_SERVER_ERROR' : 'BAD_REQUEST'),
    clientMessage,
    err?.details
  );
};

const notFoundHandler = (req, res, _next) => {
  return sendError(res, 404, 'NOT_FOUND', `Route not found: ${req.method} ${req.originalUrl}`);
};

module.exports = {
  AppError,
  sendError,
  errorHandler,
  notFoundHandler,
};
