const crypto = require('crypto');

let testEphemeralSecret = null;

/**
 * Validates required environment configuration at startup.
 * Fails fast in production if JWT_SECRET is missing or insecure.
 */
function validateEnv() {
  const secret = process.env.JWT_SECRET;
  const isPlaceholder = secret === 'your_jwt_secret_here' || secret === 'secret';

  if (process.env.NODE_ENV === 'production') {
    if (!secret || secret.trim().length < 16 || isPlaceholder) {
      throw new Error(
        'FATAL: JWT_SECRET must be set to a strong secret (at least 16 characters) in production.'
      );
    }
  }
}

/**
 * Returns the JWT signing secret without ever falling back to a hardcoded string.
 * In test mode only, generates a process-scoped random secret if none is provided.
 */
function getJwtSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET !== 'your_jwt_secret_here') {
    return process.env.JWT_SECRET;
  }
  if (process.env.NODE_ENV === 'test') {
    if (!testEphemeralSecret) {
      testEphemeralSecret = crypto.randomBytes(32).toString('hex');
    }
    return testEphemeralSecret;
  }
  throw new Error('JWT_SECRET environment variable is required');
}

/**
 * Parses configured CORS allowed origins from CLIENT_URL (comma-separated).
 * Defaults to Vite dev port (5173) and CRA/Nginx port (3000) in non-production.
 */
function getAllowedOrigins() {
  const raw = process.env.CLIENT_URL;
  if (raw && raw.trim()) {
    return raw
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
  }
  return ['http://localhost:5173', 'http://localhost:3000'];
}

module.exports = {
  validateEnv,
  getJwtSecret,
  getAllowedOrigins,
};
