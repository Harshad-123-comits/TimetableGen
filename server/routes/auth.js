const express = require('express');
const router = express.Router();
const {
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

router.post('/register', protect, authorize('ADMIN'), validate(registerSchema), registerUser);
router.post('/login', validate(loginSchema), loginUser);
router.post('/refresh', validate(refreshSchema), refreshAccessToken);
router.post('/logout', protect, logoutUser);
router.get('/me', protect, getMe);
router.get('/users', protect, authorize('ADMIN'), listUsers);

module.exports = router;
