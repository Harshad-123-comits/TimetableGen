const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');

const shouldSkipRateLimit = () =>
  process.env.NODE_ENV === 'test' && process.env.ENABLE_RATE_LIMIT_IN_TEST !== 'true';

const buildRateLimitHandler = (message) => (req, res, _next, options) => {
  const resetMs = req.rateLimit?.resetTime
    ? req.rateLimit.resetTime.getTime() - Date.now()
    : options.windowMs || 15 * 60 * 1000;
  const retryAfterSeconds = Math.max(1, Math.ceil(resetMs / 1000));
  res.setHeader('Retry-After', String(retryAfterSeconds));
  return res.status(options.statusCode || 429).json({
    success: false,
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: `${message} Please retry after ${retryAfterSeconds} seconds.`,
      details: { retryAfterSeconds },
    },
  });
};

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.GLOBAL_RATE_LIMIT_MAX || 1000),
  standardHeaders: true,
  legacyHeaders: false,
  skip: shouldSkipRateLimit,
  handler: buildRateLimitHandler('Too many requests.'),
});

const authIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_IP_RATE_LIMIT_MAX || 50),
  standardHeaders: true,
  legacyHeaders: false,
  skip: shouldSkipRateLimit,
  keyGenerator: (req) => ipKeyGenerator(req.ip || ''),
  handler: buildRateLimitHandler('Too many authentication attempts from this IP.'),
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT_MAX || 20),
  standardHeaders: true,
  legacyHeaders: false,
  skip: shouldSkipRateLimit,
  keyGenerator: (req) => {
    const ipKey = ipKeyGenerator(req.ip || '');
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return email ? `${ipKey}:${email}` : ipKey;
  },
  handler: buildRateLimitHandler('Too many authentication attempts.'),
});

const expensiveLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.EXPENSIVE_RATE_LIMIT_MAX || 30),
  standardHeaders: true,
  legacyHeaders: false,
  skip: shouldSkipRateLimit,
  keyGenerator: (req) => {
    if (req.user && req.user._id) {
      return `user:${req.user._id.toString()}`;
    }
    return ipKeyGenerator(req.ip || '');
  },
  handler: buildRateLimitHandler('Too many heavy computation requests.'),
});

module.exports = {
  globalLimiter,
  authIpLimiter,
  authLimiter,
  expensiveLimiter,
};
