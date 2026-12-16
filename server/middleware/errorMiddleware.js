const errorHandler = (err, req, res, next) => {
  console.log("==> ERROR TRIGGERED:", err.name, err.message, err.code);
  const errMsg = typeof err === 'string' ? err : (err.message || '');
  const errName = err.name || '';
  if (err.status === 404 || errName === 'NotFoundError' || errMsg.includes('Not Found')) {
    return res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Route not found.' }
    });
  }
  
  console.error('Unhandled Error:', err.stack || err.message || err);

  const statusCode = res.statusCode && res.statusCode !== 200 ? res.statusCode : 500;
  
  if (err.name === 'ValidationError') {
    return res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: err.message,
        details: err.errors
      }
    });
  }
  
  if (err.name === 'CastError') {
    return res.status(400).json({
      success: false,
      error: {
        code: 'CAST_ERROR',
        message: 'Invalid ID format'
      }
    });
  }

  res.status(statusCode === 200 ? 500 : statusCode).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: process.env.NODE_ENV === 'production' ? 'An unexpected error occurred.' : err.message
    }
  });
};

const notFoundHandler = (req, res, next) => {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: 'Route not found.'
    }
  });
};

module.exports = { errorHandler, notFoundHandler };
