const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { getJwtSecret } = require('../config/env');
const { sendError } = require('./errorMiddleware');

const protect = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return sendError(res, 401, 'UNAUTHORIZED', 'Not authorized, no token');
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return sendError(res, 401, 'UNAUTHORIZED', 'Not authorized, no token');
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    const user = await User.findById(decoded.id).select('-password');
    if (!user || user.isActive === false) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Not authorized, user not found or inactive');
    }

    req.user = user;
    return next();
  } catch (error) {
    if (req.log) {
      req.log.warn({ err: error }, 'JWT verification failed');
    }
    return sendError(res, 401, 'UNAUTHORIZED', 'Not authorized, token failed');
  }
};

const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Not authorized');
    }
    if (!roles.includes(req.user.role)) {
      return sendError(
        res,
        403,
        'FORBIDDEN',
        `User role ${req.user.role} is not authorized to access this route`
      );
    }
    return next();
  };
};

module.exports = { protect, authorize };
