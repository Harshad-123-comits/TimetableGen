const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const dotenv = require('dotenv');
const helmet = require('helmet');

const { validateEnv, getAllowedOrigins } = require('./config/env');
const logger = require('./utils/logger');
const requestIdMiddleware = require('./middleware/requestIdMiddleware');
const { sanitizeMiddleware } = require('./middleware/sanitizeMiddleware');
const { globalLimiter, authIpLimiter, authLimiter } = require('./middleware/rateLimitMiddleware');
const { errorHandler, notFoundHandler } = require('./middleware/errorMiddleware');
const solverQueue = require('./services/solverQueue');

// Load env vars (adjust path if needed)
dotenv.config({ path: '../.env' });
validateEnv();

if (!process.env.MONGODB_URI && process.env.NODE_ENV !== 'test') {
  logger.warn('MONGODB_URI missing from environment; defaulting to local MongoDB');
}

const app = express();

// Trust reverse proxy (nginx) for accurate client IP / rate limiting
app.set('trust proxy', process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) || true : 1);

// Request ID & Logger
app.use(requestIdMiddleware);

// Security Middleware
app.use(helmet());

const allowedOrigins = getAllowedOrigins();
const corsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
      return callback(null, true);
    }
    return callback(new Error(`Origin ${origin} not allowed by CORS`));
  },
  credentials: true,
  optionsSuccessStatus: 200,
};
app.use(cors(corsOptions));
app.use(express.json({ limit: '10mb' }));
app.use(sanitizeMiddleware);

// Apply global limiter (conditionally skipped in tests)
app.use('/api', globalLimiter);

// Database connection
let server;
const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/timetable');
    logger.info({ host: conn.connection.host }, 'MongoDB connected');
  } catch (err) {
    logger.error({ err }, 'MongoDB connection failed');
    process.exit(1);
  }
};

if (process.env.NODE_ENV !== 'test') {
  connectDB();
}

// Health Check
app.use('/api/health', require('./routes/health'));

// Auth routes + dual IP/email limiters
app.use('/api/auth', authIpLimiter, authLimiter, require('./routes/auth'));

// Protected API Routes
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/setup', require('./routes/setup'));
app.use('/api/calendar', require('./routes/calendar'));
app.use('/api/config', require('./routes/config'));
app.use('/api/academic', require('./routes/academic'));
app.use('/api/faculty', require('./routes/faculty'));
app.use('/api/subject', require('./routes/subject'));
app.use('/api/equipment', require('./routes/equipment'));
app.use('/api/resources', require('./routes/resources'));
app.use('/api/resource-validation', require('./routes/resourceValidation'));
app.use('/api/constraints', require('./routes/constraints'));
app.use('/api/scheduler', require('./routes/scheduler'));
app.use('/api/wizard-sessions', require('./routes/wizard'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/import', require('./routes/import'));
app.use('/api/export', require('./routes/export'));
app.use('/api/reports', require('./routes/export'));

app.get('/', (_req, res) => {
  res.send('College Timetable API is running...');
});

// 404 & Error handling
app.use(notFoundHandler);
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

if (process.env.NODE_ENV !== 'test') {
  server = app.listen(PORT, () => {
    logger.info({ env: process.env.NODE_ENV || 'development', port: PORT }, 'Server started');
  });
}

// Graceful shutdown with 10s force-exit timeout
const shutdown = async () => {
  logger.info('SIGTERM/SIGINT received, shutting down gracefully');
  const forceExitTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out after 10s, forcing exit');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  solverQueue.killAllChildren();
  if (server) {
    server.close(async () => {
      logger.info('HTTP server closed');
      await mongoose.connection.close();
      logger.info('MongoDB connection closed');
      process.exit(0);
    });
  } else {
    await mongoose.connection.close();
    process.exit(0);
  }
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

if (process.env.NODE_ENV !== 'test') {
  process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'Unhandled promise rejection');
  });
  process.on('uncaughtException', (err) => {
    logger.fatal({ err }, 'Uncaught exception detected');
    process.exit(1);
  });
}

module.exports = app; // For testing
