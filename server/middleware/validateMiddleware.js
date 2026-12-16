const { ZodError } = require('zod');
const { sendError } = require('./errorMiddleware');

/**
 * Validates req.body, req.query, and/or req.params against Zod schemas.
 * Returns consistent { success: false, error: { code, message, details } } on failure.
 */
const validate = (schemas = {}) => {
  return (req, res, next) => {
    try {
      if (schemas.params) {
        const parsedParams = schemas.params.parse(req.params);
        req.params = parsedParams;
      }
      if (schemas.query) {
        const parsedQuery = schemas.query.parse(req.query);
        // Express 5 req.query is getter-only; copy validated keys back if object
        if (req.query && typeof req.query === 'object') {
          for (const key of Object.keys(req.query)) {
            if (!(key in parsedQuery)) {
              delete req.query[key];
            }
          }
          Object.assign(req.query, parsedQuery);
        }
      }
      if (schemas.body) {
        req.body = schemas.body.parse(req.body);
      }
      return next();
    } catch (err) {
      if (err instanceof ZodError) {
        const details = err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
          code: issue.code,
        }));
        return sendError(res, 400, 'VALIDATION_ERROR', details[0]?.message || 'Validation failed', details);
      }
      return next(err);
    }
  };
};

module.exports = { validate };
