/**
 * Express 5-compatible NoSQL injection sanitizer.
 * Recursively strips keys starting with '$' or containing '.' as well as
 * prototype pollution keys ('__proto__', 'constructor', 'prototype').
 * Mutates req.query in-place because req.query is getter-only in Express 5.
 */
const FORBIDDEN_PROPS = new Set(['__proto__', 'constructor', 'prototype']);

function isUnsafeKey(key) {
  return key.startsWith('$') || key.includes('.') || FORBIDDEN_PROPS.has(key);
}

function sanitizeValue(value, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date || Buffer.isBuffer(value)) {
    return value;
  }
  if (seen.has(value)) {
    return value;
  }
  seen.add(value);

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      value[i] = sanitizeValue(value[i], seen);
    }
    return value;
  }

  for (const key of Object.keys(value)) {
    if (isUnsafeKey(key)) {
      delete value[key];
    } else {
      value[key] = sanitizeValue(value[key], seen);
    }
  }
  return value;
}

const sanitizeMiddleware = (req, _res, next) => {
  if (req.body && typeof req.body === 'object') {
    sanitizeValue(req.body);
  }
  if (req.params && typeof req.params === 'object') {
    sanitizeValue(req.params);
  }
  if (req.query && typeof req.query === 'object') {
    sanitizeValue(req.query);
  }
  next();
};

module.exports = { sanitizeMiddleware, sanitizeValue };
