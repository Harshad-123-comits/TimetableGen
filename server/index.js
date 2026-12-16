const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const dotenv = require('dotenv');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const { errorHandler, notFoundHandler } = require('./middleware/errorMiddleware');

// Load env vars (adjust path if needed)
dotenv.config({ path: '../.env' });
if (!process.env.MONGODB_URI && process.env.NODE_ENV !== 'test') {
  console.warn('MONGODB_URI missing from environment');
}

const app = express();

// Security Middleware
app.use(helmet());

const corsOptions = {
  origin: process.env.CLIENT_URL || 'http://localhost:3000',
  credentials: true,
  optionsSuccessStatus: 200
};
app.use(cors(corsOptions));
app.use(express.json({ limit: '10mb' }));

// Rate Limiters
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10000, // Limit each IP to 10000 requests per window for dev
  standardHeaders: true,
  legacyHeaders: false,
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20, 
  standardHeaders: true,
  legacyHeaders: false,
});

const expensiveLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10, // Max 10 expensive ops per IP
  standardHeaders: true,
  legacyHeaders: false,
});

// Apply global limiter (conditionally skip in tests to prevent failures)
if (process.env.NODE_ENV !== 'test') {
  app.use('/api', globalLimiter);
}

// Database connection
let server;
const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/timetable');
    console.log(`MongoDB Connected: ${conn.connection.host}`);
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
};

if (process.env.NODE_ENV !== 'test') {
  connectDB();
}

// Health Check
app.use('/api/health', require('./routes/health'));

// Apply specific limiters
if (process.env.NODE_ENV !== 'test') {
  app.use('/api/auth', authLimiter);
  app.use('/api/scheduler/generate', expensiveLimiter);
  app.use('/api/import/timetable', expensiveLimiter);
  app.use('/api/constraints/ai', expensiveLimiter);
}
app.use('/api/auth', require('./routes/auth'));

// General Routes
app.use('/api/config', require('./routes/config'));
app.use('/api/academic', require('./routes/academic'));
app.use('/api/faculty', require('./routes/faculty'));
app.use('/api/subject', require('./routes/subject'));
app.use('/api/equipment', require('./routes/equipment'));
app.use('/api/resources', require('./routes/resources'));
app.use('/api/resource-validation', require('./routes/resourceValidation'));
app.use('/api/constraints', require('./routes/constraints'));
app.use('/api/scheduler', require('./routes/scheduler'));
app.use('/api/import', require('./routes/import'));
app.use('/api/export', require('./routes/export'));
app.use('/api/reports', require('./routes/export'));

app.get('/', (req, res) => {
  res.send('College Timetable API is running...');
});

// Error handling and 404
// Error handling and 404
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

if (process.env.NODE_ENV !== 'test') {
  server = app.listen(PORT, () => {
    console.log(`Server running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`);
  });
}

// Graceful shutdown
const shutdown = async () => {
  console.log('SIGTERM/SIGINT received, shutting down gracefully');
  if (server) {
    server.close(async () => {
      console.log('HTTP server closed');
      await mongoose.connection.close();
      console.log('MongoDB connection closed');
      process.exit(0);
    });
  } else {
    await mongoose.connection.close();
    process.exit(0);
  }
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

module.exports = app; // For testing
