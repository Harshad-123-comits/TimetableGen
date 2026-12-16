const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const { getJwtSecret } = require('../config/env');
const { sendError } = require('../middleware/errorMiddleware');

const ACCESS_TOKEN_EXPIRY = process.env.JWT_EXPIRES_IN || '15m';
const REFRESH_TOKEN_TTL_DAYS = Number(process.env.JWT_REFRESH_DAYS || 7);

const hashToken = (rawToken) => crypto.createHash('sha256').update(rawToken).digest('hex');

const generateAccessToken = (id, role) => {
  return jwt.sign({ id, role }, getJwtSecret(), {
    expiresIn: ACCESS_TOKEN_EXPIRY,
  });
};

const issueRefreshToken = async (userId) => {
  const rawToken = crypto.randomBytes(40).toString('hex');
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  await RefreshToken.create({
    userId,
    tokenHash: hashToken(rawToken),
    expiresAt,
  });
  return rawToken;
};

// @desc    Check if initial admin bootstrap is needed (no users exist yet)
// @route   GET /api/auth/bootstrap-status
// @access  Public
exports.getBootstrapStatus = async (_req, res, next) => {
  try {
    const count = await User.countDocuments();
    return res.status(200).json({ needsBootstrap: count === 0 });
  } catch (error) {
    return next(error);
  }
};

// @desc    Register new user (First user bootstrap becomes ADMIN; afterwards ADMIN-only)
// @route   POST /api/auth/register
// @access  Bootstrap or ADMIN
exports.registerUser = async (req, res, next) => {
  try {
    const { name, email, password, role, department, facultyId } = req.body;
    const normalizedEmail = email.trim().toLowerCase();

    const userCount = await User.countDocuments();
    const isBootstrap = userCount === 0;

    if (!isBootstrap) {
      if (!req.user) {
        return sendError(res, 401, 'UNAUTHORIZED', 'Authentication required to register users');
      }
      if (req.user.role !== 'ADMIN') {
        return sendError(res, 403, 'FORBIDDEN', 'Only ADMIN can register new users');
      }
    }

    const userExists = await User.findOne({ email: normalizedEmail });
    if (userExists) {
      return sendError(res, 400, 'USER_EXISTS', 'User already exists');
    }

    // Never trust client-supplied role during bootstrap (always ADMIN) or non-admin calls
    const assignedRole = isBootstrap
      ? 'ADMIN'
      : req.user?.role === 'ADMIN' && ['ADMIN', 'HOD', 'FACULTY'].includes(role)
        ? role
        : 'FACULTY';

    const user = await User.create({
      name,
      email: normalizedEmail,
      password,
      role: assignedRole,
      department,
      facultyId: facultyId || undefined,
    });

    const token = generateAccessToken(user._id, user.role);
    const refreshToken = await issueRefreshToken(user._id);

    return res.status(201).json({
      _id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      department: user.department,
      facultyId: user.facultyId,
      token,
      refreshToken,
    });
  } catch (error) {
    return next(error);
  }
};

// @desc    Authenticate a user
// @route   POST /api/auth/login
// @access  Public
exports.loginUser = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const normalizedEmail = email.trim().toLowerCase();

    const user = await User.findOne({ email: normalizedEmail }).select('+password');

    if (!user || user.isActive === false || !(await user.matchPassword(password))) {
      return sendError(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials');
    }

    const token = generateAccessToken(user._id, user.role);
    const refreshToken = await issueRefreshToken(user._id);

    return res.json({
      _id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      department: user.department,
      facultyId: user.facultyId,
      token,
      refreshToken,
    });
  } catch (error) {
    return next(error);
  }
};

// @desc    Rotate refresh token and issue a new access token
// @route   POST /api/auth/refresh
// @access  Public (with valid refresh token)
exports.refreshAccessToken = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    const tokenDoc = await RefreshToken.findOne({
      tokenHash: hashToken(refreshToken),
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    });

    if (!tokenDoc) {
      return sendError(res, 401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired');
    }

    const user = await User.findById(tokenDoc.userId);
    if (!user || user.isActive === false) {
      return sendError(res, 401, 'UNAUTHORIZED', 'User not found or inactive');
    }

    // Rotate token
    tokenDoc.revokedAt = new Date();
    await tokenDoc.save();

    const newAccessToken = generateAccessToken(user._id, user.role);
    const newRefreshToken = await issueRefreshToken(user._id);

    return res.json({
      token: newAccessToken,
      refreshToken: newRefreshToken,
      user: {
        _id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department,
        facultyId: user.facultyId,
      },
    });
  } catch (error) {
    return next(error);
  }
};

// @desc    Logout user and revoke refresh token
// @route   POST /api/auth/logout
// @access  Private
exports.logoutUser = async (req, res, next) => {
  try {
    const { refreshToken } = req.body || {};
    if (refreshToken && typeof refreshToken === 'string') {
      await RefreshToken.updateOne(
        { tokenHash: hashToken(refreshToken), revokedAt: null },
        { $set: { revokedAt: new Date() } }
      );
    }
    return res.status(200).json({ success: true, message: 'Logged out successfully' });
  } catch (error) {
    return next(error);
  }
};

// @desc    Get current user data
// @route   GET /api/auth/me
// @access  Private
exports.getMe = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return sendError(res, 401, 'UNAUTHORIZED', 'User not found');
    }
    return res.status(200).json(user);
  } catch (error) {
    return next(error);
  }
};

// @desc    List all users (ADMIN only)
// @route   GET /api/auth/users
// @access  Private (ADMIN)
exports.listUsers = async (_req, res, next) => {
  try {
    const users = await User.find().select('-password').sort({ createdAt: -1 }).lean();
    return res.status(200).json(users);
  } catch (error) {
    return next(error);
  }
};
