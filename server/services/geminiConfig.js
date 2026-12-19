const DEFAULT_CONSTRAINT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_IMPORT_MODEL = 'gemini-3.5-flash';
const DEFAULT_IMPORT_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

const state = {
  lastSuccessfulCheck: null,
  lastSuccessfulModel: null,
  lastSuccessfulOperation: null,
};

function isGeminiConfigured() {
  const key = String(process.env.GEMINI_API_KEY || '').trim();
  return Boolean(key && key !== 'your_gemini_api_key_here');
}

function getConstraintModel() {
  const raw = String(process.env.GEMINI_MODEL || '').trim();
  return raw || DEFAULT_CONSTRAINT_MODEL;
}

function getImportModel() {
  const importModel = String(process.env.GEMINI_IMPORT_MODEL || '').trim();
  if (importModel) return importModel;
  const sharedModel = String(process.env.GEMINI_MODEL || '').trim();
  return sharedModel || DEFAULT_IMPORT_MODEL;
}

function getImportFallbackModel() {
  const fb = String(process.env.GEMINI_IMPORT_FALLBACK_MODEL || '').trim();
  return fb || DEFAULT_IMPORT_FALLBACK_MODEL;
}

function recordGeminiSuccess(operation, model) {
  state.lastSuccessfulCheck = new Date().toISOString();
  state.lastSuccessfulModel = model || null;
  state.lastSuccessfulOperation = operation || null;
}

function getAiHealthStatus() {
  return {
    configured: isGeminiConfigured(),
    constraintModel: getConstraintModel(),
    importModel: getImportModel(),
    importFallbackModel: getImportFallbackModel(),
    lastSuccessfulCheck: state.lastSuccessfulCheck,
  };
}

function resetAiHealthStatus() {
  state.lastSuccessfulCheck = null;
  state.lastSuccessfulModel = null;
  state.lastSuccessfulOperation = null;
}

function classifyGeminiError(error, modelEnvVar = 'GEMINI_MODEL') {
  const status = Number(error?.status || error?.statusCode || error?.response?.status || 0);
  const message = String(error?.message || 'Unknown Gemini error');
  const lower = message.toLowerCase();

  if (status === 404 || /\b404\b/.test(lower) || lower.includes('not_found') || lower.includes('not found')) {
    return {
      code: 'GEMINI_MODEL_NOT_FOUND',
      httpStatus: 502,
      envVar: modelEnvVar,
      message: `Gemini model not found (404). Update ${modelEnvVar} to a supported model (for example gemini-3.5-flash-lite or gemini-3.5-flash).`,
    };
  }

  if (
    status === 401 ||
    status === 403 ||
    /\b40[13]\b/.test(lower) ||
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('invalid api key') ||
    lower.includes('unauthorized')
  ) {
    return {
      code: 'GEMINI_INVALID_KEY',
      httpStatus: 502,
      envVar: 'GEMINI_API_KEY',
      message: 'Gemini API key was rejected (401/403). Check or rotate GEMINI_API_KEY.',
    };
  }

  if (
    status === 429 ||
    /\b429\b/.test(lower) ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  ) {
    return {
      code: 'GEMINI_QUOTA_EXCEEDED',
      httpStatus: 429,
      envVar: 'GEMINI_API_KEY',
      message: 'Gemini API quota or rate limit exceeded (429). Retry shortly or check billing/quota for GEMINI_API_KEY.',
    };
  }

  if (lower.includes('timed out') || lower.includes('timeout')) {
    return {
      code: 'GEMINI_PARSE_ERROR',
      httpStatus: 504,
      envVar: modelEnvVar,
      message: `Gemini request timed out using ${modelEnvVar}. Retry or adjust GEMINI_TIMEOUT_MS.`,
    };
  }

  if (status === 503 || /\b503\b/.test(lower) || lower.includes('unavailable') || lower.includes('high demand')) {
    return {
      code: 'GEMINI_SERVICE_UNAVAILABLE',
      httpStatus: 503,
      envVar: modelEnvVar,
      message: `Gemini model temporarily overloaded (503). Retry shortly or change ${modelEnvVar} / GEMINI_IMPORT_FALLBACK_MODEL.`,
    };
  }

  return {
    code: 'GEMINI_PARSE_ERROR',
    httpStatus: 502,
    envVar: modelEnvVar,
    message: `Gemini request failed (${message}). Check ${modelEnvVar} and GEMINI_API_KEY.`,
  };
}

module.exports = {
  DEFAULT_CONSTRAINT_MODEL,
  DEFAULT_IMPORT_MODEL,
  DEFAULT_IMPORT_FALLBACK_MODEL,
  isGeminiConfigured,
  getConstraintModel,
  getImportModel,
  getImportFallbackModel,
  recordGeminiSuccess,
  getAiHealthStatus,
  resetAiHealthStatus,
  classifyGeminiError,
};
