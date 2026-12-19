const { GoogleGenAI } = require('@google/genai');
const { z } = require('zod');
const { AppError } = require('../middleware/errorMiddleware');
const {
  isGeminiConfigured,
  getImportModel,
  getImportFallbackModel,
  recordGeminiSuccess,
  classifyGeminiError,
} = require('./geminiConfig');

const ReferenceSchema = z
  .object({
    text: z.string().optional().default(''),
  })
  .optional();

const ImportProposalSchema = z.object({
  status: z.string().optional().default('PROPOSAL'),
  days: z.array(z.string()).default([]),
  periods: z.array(z.any()).default([]),
  entries: z
    .array(
      z.object({
        day: z.string().min(1, 'Entry day is required'),
        startPeriodReference: ReferenceSchema,
        subjectReference: ReferenceSchema,
        facultyReference: ReferenceSchema,
        roomReference: ReferenceSchema,
        divisionReference: ReferenceSchema,
      })
    )
    .default([]),
  unresolvedEntities: z.array(z.string()).default([]),
  warnings: z.array(z.string()).default([]),
});

const GEMINI_TIMEOUT_MS = Number(process.env.GEMINI_TIMEOUT_MS || 30000);
const GEMINI_MAX_RETRIES = Number(process.env.GEMINI_MAX_RETRIES || 2);
const GEMINI_RETRY_BASE_MS = Number(process.env.GEMINI_RETRY_BASE_MS || 400);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const isTransientOverloadOrRateLimit = (err) => {
  const status = Number(err?.status || err?.statusCode || err?.response?.status || 0);
  const lower = String(err?.message || '').toLowerCase();
  return (
    status === 503 ||
    status === 429 ||
    /\b(503|429)\b/.test(lower) ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit')
  );
};

const withTimeout = async (promise, ms) => {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Gemini request timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

async function generateImportProposal(ocrResult, options = {}) {
  const configured = isGeminiConfigured();
  const apiKey = process.env.GEMINI_API_KEY;
  if (!options.aiClient && (!configured || process.env.NODE_ENV === 'test' || process.env.CI === 'true')) {
    throw new AppError(
      configured
        ? 'Live Gemini API calls are disabled in test/CI environments unless an aiClient stub is supplied.'
        : 'GEMINI_API_KEY is not configured. Set GEMINI_API_KEY in your environment to enable AI timetable extraction.',
      503,
      'IMPORT_SERVICE_UNAVAILABLE'
    );
  }

  const ai = options.aiClient || new GoogleGenAI({ apiKey });
  const timeoutMs = options.timeoutMs || GEMINI_TIMEOUT_MS;
  const maxRetries = options.maxRetries ?? GEMINI_MAX_RETRIES;
  const retryBaseMs = options.retryBaseMs ?? GEMINI_RETRY_BASE_MS;
  const modelName = getImportModel();
  const fallbackModel = getImportFallbackModel();

  const schema = {
    type: 'OBJECT',
    properties: {
      status: { type: 'STRING' },
      days: { type: 'ARRAY', items: { type: 'STRING' } },
      periods: { type: 'ARRAY', items: { type: 'STRING' } },
      entries: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            day: { type: 'STRING' },
            startPeriodReference: { type: 'OBJECT', properties: { text: { type: 'STRING' } } },
            subjectReference: { type: 'OBJECT', properties: { text: { type: 'STRING' } } },
            facultyReference: { type: 'OBJECT', properties: { text: { type: 'STRING' } } },
            roomReference: { type: 'OBJECT', properties: { text: { type: 'STRING' } } },
            divisionReference: { type: 'OBJECT', properties: { text: { type: 'STRING' } } },
          },
        },
      },
      unresolvedEntities: { type: 'ARRAY', items: { type: 'STRING' } },
      warnings: { type: 'ARRAY', items: { type: 'STRING' } },
    },
    required: ['status', 'days', 'periods', 'entries', 'unresolvedEntities', 'warnings'],
  };

  const prompt = `
  You are an expert at extracting structured college timetables from OCR text.
  Extract the timetable layout, days, time periods, and class sessions.
  Return ONLY a valid JSON object matching the schema.
  Do not invent MongoDB ObjectIds.

  OCR Text:
  ${JSON.stringify(ocrResult, null, 2)}
  `;

  const tryWithModel = async (targetModel, retriesCount) => {
    let err;
    for (let attempt = 0; attempt <= retriesCount; attempt++) {
      try {
        const response = await withTimeout(
          ai.models.generateContent({
            model: targetModel,
            contents: prompt,
            config: {
              responseMimeType: 'application/json',
              responseSchema: schema,
            },
          }),
          timeoutMs
        );

        const rawText = typeof response.text === 'function' ? response.text() : response.text;
        const parsedJson = JSON.parse(rawText);
        const validated = ImportProposalSchema.parse(parsedJson);
        recordGeminiSuccess('import_parse', targetModel);
        return validated;
      } catch (error) {
        err = error;
        const diag = classifyGeminiError(error, 'GEMINI_IMPORT_MODEL');
        // Never retry invalid API key or unknown model
        if (diag.code === 'GEMINI_INVALID_KEY' || diag.code === 'GEMINI_MODEL_NOT_FOUND') {
          break;
        }
        if (attempt < retriesCount && isTransientOverloadOrRateLimit(error)) {
          const delayMs = retryBaseMs * Math.pow(2, attempt);
          if (delayMs > 0) await sleep(delayMs);
        }
      }
    }
    throw err;
  };

  let lastError;
  try {
    return await tryWithModel(modelName, maxRetries);
  } catch (error) {
    lastError = error;
    if (fallbackModel && fallbackModel !== modelName && isTransientOverloadOrRateLimit(error)) {
      try {
        return await tryWithModel(fallbackModel, 0);
      } catch (fbError) {
        lastError = fbError;
      }
    }
  }

  const diag = classifyGeminiError(lastError, 'GEMINI_IMPORT_MODEL');
  throw new AppError(diag.message, diag.httpStatus, diag.code);
}

module.exports = {
  generateImportProposal,
  ImportProposalSchema,
};
