const { GoogleGenAI } = require('@google/genai');
const { z } = require('zod');
const { AppError } = require('../middleware/errorMiddleware');
const {
  isGeminiConfigured,
  getImportModel,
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
  if (!options.aiClient && !configured) {
    throw new AppError(
      'GEMINI_API_KEY is not configured. Set GEMINI_API_KEY in your environment to enable AI timetable extraction.',
      503,
      'IMPORT_SERVICE_UNAVAILABLE'
    );
  }

  const ai = options.aiClient || new GoogleGenAI({ apiKey });
  const timeoutMs = options.timeoutMs || GEMINI_TIMEOUT_MS;
  const maxRetries = options.maxRetries ?? GEMINI_MAX_RETRIES;
  const modelName = getImportModel();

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

  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model: modelName,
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
      recordGeminiSuccess('import_parse', modelName);
      return validated;
    } catch (error) {
      lastError = error;
    }
  }

  const diag = classifyGeminiError(lastError, 'GEMINI_IMPORT_MODEL');
  throw new AppError(diag.message, diag.httpStatus, diag.code);
}

module.exports = {
  generateImportProposal,
  ImportProposalSchema,
};
