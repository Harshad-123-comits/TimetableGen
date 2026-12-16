const express = require('express');
const router = express.Router();
const User = require('../models/User');
const {
  getBootstrapStatus,
  registerUser,
  loginUser,
  refreshAccessToken,
  logoutUser,
  getMe,
  listUsers,
} = require('../controllers/authController');
const { protect, authorize } = require('../middleware/authMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const { registerSchema, loginSchema, refreshSchema } = require('../utils/schemas');

/**
 * Allows public registration ONLY when zero users exist in the database (first-admin bootstrap).
 * Once any user exists, enforces protect + ADMIN authorization.
 */
const allowBootstrapOrAdmin = async (req, res, next) => {
  try {
    const count = await User.countDocuments();
    if (count === 0) {
      return next();
    }
    return protect(req, res, (err) => {
      if (err) return next(err);
      return authorize('ADMIN')(req, res, next);
    });
  } catch (error) {
    return next(error);
  }
};

router.get('/bootstrap-status', getBootstrapStatus);
router.post('/register', allowBootstrapOrAdmin, validate(registerSchema), registerUser);
router.post('/login', validate(loginSchema), loginUser);
router.post('/refresh', validate(refreshSchema), refreshAccessToken);
router.post('/logout', protect, logoutUser);
router.get('/me', protect, getMe);
router.get('/users', protect, authorize('ADMIN'), listUsers);

module.exports = router;
