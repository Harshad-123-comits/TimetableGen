const { GoogleGenAI } = require('@google/genai');
const FacultyModule = require('../models/Faculty');
const Faculty = FacultyModule.Faculty || FacultyModule;
const { registry } = require('./constraintRegistry');
const {
  isGeminiConfigured,
  getConstraintModel,
  recordGeminiSuccess,
  classifyGeminiError,
} = require('./geminiConfig');

const HONORIFIC_TOKENS = new Set(['prof', 'prof.', 'dr', 'dr.', 'mr', 'mr.', 'mrs', 'mrs.', 'ms', 'ms.', 'miss', 'sir', 'madam']);

const escapeRegex = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const containsWord = (haystackLower, token) => {
  const clean = escapeRegex(token.toLowerCase());
  if (!clean) return false;
  return new RegExp(`(?:^|[^a-z0-9])${clean}(?:$|[^a-z0-9])`, 'i').test(haystackLower);
};

class GeminiConstraintService {
  constructor() {
    this._lastApiKey = null;
    this._realClient = null;
    this._defaultGenerateContent = (params) => this._getRealAiClient().models.generateContent(params);
    this.ai = {
      models: {
        generateContent: this._defaultGenerateContent,
      },
    };
  }

  _getRealAiClient() {
    if (process.env.NODE_ENV === 'test' || process.env.CI === 'true') {
      throw new Error('Live Gemini calls disabled in test/CI mode');
    }
    const currentKey = String(process.env.GEMINI_API_KEY || '').trim();
    if (!currentKey || currentKey === 'your_gemini_api_key_here') {
      throw new Error('GEMINI_API_KEY is not configured');
    }
    if (!this._realClient || currentKey !== this._lastApiKey) {
      this._lastApiKey = currentKey;
      this._realClient = new GoogleGenAI({ apiKey: currentKey });
    }
    return this._realClient;
  }

  async parseLocallyFallback(naturalLanguage, meta = {}) {
    const text = String(naturalLanguage || '').trim();
    const lower = text.toLowerCase();
    const fallbackMeta = {
      fallbackUsed: true,
      ...(meta.notice ? { notice: meta.notice } : {}),
      ...(meta.aiError ? { aiError: meta.aiError } : {}),
    };

    // Safely try matching active faculty names in DB without guessing across ambiguous candidates
    let allFac = [];
    try {
      const q = Faculty.find({ isActive: true });
      if (q && typeof q.select === 'function') {
        allFac = await q.select('_id name').lean();
      } else if (Array.isArray(q)) {
        allFac = q;
      } else if (q && typeof q.then === 'function') {
        allFac = await q;
      }
    } catch {
      allFac = [];
    }

    const matchedFacList = [];
    const exactMatchedList = [];
    for (const f of allFac || []) {
      if (!f?.name) continue;
      const fullLower = f.name.toLowerCase().trim();
      const parts = fullLower
        .split(/\s+/)
        .map((p) => p.replace(/\.$/, ''))
        .filter((p) => p.length > 2 && !HONORIFIC_TOKENS.has(p));

      const fullMatch = containsWord(lower, fullLower);
      const partMatch = parts.some((p) => containsWord(lower, p));
      if (fullMatch) exactMatchedList.push(f);
      if (fullMatch || partMatch) matchedFacList.push(f);
    }

    let matchedFac = null;
    if (exactMatchedList.length === 1) {
      matchedFac = exactMatchedList[0];
    } else if (matchedFacList.length > 1) {
      return {
        status: 'ENTITY_AMBIGUOUS',
        message: `Multiple faculty members match the input "${text}". Please select one candidate.`,
        matches: matchedFacList.map((m) => ({ id: m._id, name: m.name })),
        ...fallbackMeta,
      };
    } else if (matchedFacList.length === 1) {
      matchedFac = matchedFacList[0];
    }

    const target = matchedFac ? { facultyId: matchedFac._id } : {};
    const scope = matchedFac ? 'FACULTY' : 'COLLEGE';

    // 1. Consecutive lectures / classes
    const consecMatch =
      lower.match(/(?:max(?:imum)?|no more than|at most)?\s*(\d+)\s+(?:consecutive|lectures?\s+in\s+a\s+row|classes?\s+in\s+a\s+row)/) ||
      lower.match(/consecutive[^0-9]*(\d+)/);
    if (consecMatch || (lower.includes('consecutive') && lower.match(/(\d+)/))) {
      const maximum = Number((consecMatch || lower.match(/(\d+)/))[1]);
      return {
        status: 'PROPOSAL',
        constraint: {
          code: 'MAX_CONSECUTIVE_LECTURES',
          name: registry.MAX_CONSECUTIVE_LECTURES.name,
          type: lower.includes('prefer') || lower.includes('soft') ? 'SOFT' : 'HARD',
          scope,
          target,
          parameters: { maximum: Math.max(1, maximum) },
          weight: 5,
        },
        ...fallbackMeta,
      };
    }

    // 2. Break rule
    if (lower.includes('break')) {
      const afterMatch = lower.match(/after\s*(\d+)/) || lower.match(/(\d+)\s*(?:consecutive|lectures?|periods?)/);
      const durMatch = lower.match(/(\d+)\s*(?:period|slot|hour)\s*break/);
      return {
        status: 'PROPOSAL',
        constraint: {
          code: 'MINIMUM_FACULTY_BREAK',
          name: registry.MINIMUM_FACULTY_BREAK.name,
          type: lower.includes('prefer') || lower.includes('soft') ? 'SOFT' : 'HARD',
          scope,
          target,
          parameters: {
            afterConsecutivePeriods: afterMatch ? Math.max(1, Number(afterMatch[1])) : 3,
            breakDurationPeriods: durMatch ? Math.max(1, Number(durMatch[1])) : 1,
          },
          weight: 6,
        },
        ...fallbackMeta,
      };
    }

    // 3. Max daily hours / lectures per day
    const dailyMatch = lower.match(/(?:max(?:imum)?|at most|no more than)?\s*(\d+)\s+(?:daily|hours?|periods?|lectures?)\s*(?:per\s*day|a\s*day|daily)?/);
    if (dailyMatch && (lower.includes('day') || lower.includes('daily') || lower.includes('hour') || lower.includes('period') || lower.includes('lecture'))) {
      return {
        status: 'PROPOSAL',
        constraint: {
          code: 'MAX_FACULTY_DAILY_HOURS',
          name: registry.MAX_FACULTY_DAILY_HOURS.name,
          type: lower.includes('prefer') || lower.includes('soft') ? 'SOFT' : 'HARD',
          scope,
          target,
          parameters: { maximumPeriods: Math.max(1, Number(dailyMatch[1])) },
          weight: 5,
        },
        ...fallbackMeta,
      };
    }

    // 4. Morning / finish-before time preference
    const timeMatch = lower.match(/(?:before|by|end\s*time|until)\s*(\d{1,2}(?::\d{2})?)/);
    if (lower.includes('morning') || lower.includes('before noon') || lower.includes('early') || timeMatch) {
      let endTime = '12:00';
      if (timeMatch) {
        const raw = timeMatch[1];
        endTime = raw.includes(':') ? raw.padStart(5, '0') : `${String(Number(raw)).padStart(2, '0')}:00`;
      }
      return {
        status: 'PROPOSAL',
        constraint: {
          code: 'PREFERRED_END_TIME',
          name: registry.PREFERRED_END_TIME.name,
          type: 'SOFT',
          scope: matchedFac ? 'FACULTY' : 'DIVISION',
          target,
          parameters: { endTime },
          weight: 8,
        },
        ...fallbackMeta,
      };
    }

    // 5. Avoid gaps
    if (lower.includes('avoid gap') || lower.includes('no gap') || lower.includes('gaps')) {
      return {
        status: 'PROPOSAL',
        constraint: {
          code: 'AVOID_GAPS',
          name: registry.AVOID_GAPS.name,
          type: lower.includes('must') || lower.includes('hard') ? 'HARD' : 'SOFT',
          scope: 'COLLEGE',
          target: {},
          parameters: { maxGapsPerDay: 0 },
          weight: 5,
        },
        ...fallbackMeta,
      };
    }

    return {
      status: 'NO_SUPPORTED_CONSTRAINT',
      message: 'Could not match a supported constraint rule. Try e.g. "Max 3 consecutive lectures", "Max 4 periods per day", "Minimum break after 3 lectures", or "Avoid gaps".',
      ...(meta.notice ? { notice: meta.notice } : {}),
      ...(meta.aiError ? { aiError: meta.aiError } : {}),
    };
  }

  /**
   * Parse natural language into structured proposal using Gemini with deterministic fallback.
   */
  async parseConstraint(naturalLanguage) {
    if (!isGeminiConfigured()) {
      return this.parseLocallyFallback(naturalLanguage, {
        notice: 'AI unavailable, using rule-based parser',
      });
    }

    const validCodes = Object.keys(registry);

    const systemPrompt = `
      You are an AI Constraint Parsing Assistant. 
      Your ONLY job is to convert natural language scheduling rules into a specific JSON schema.
      Do not invent new constraints. Only use the allowed constraint codes.

      Allowed codes: ${validCodes.join(', ')}

      Analyze the input and return a JSON object with a single "status" field and corresponding data.
      
      Status options:
      - "PROPOSAL": If you successfully matched a rule. Return the "constraint" object with "code", "type" (HARD/SOFT), "scope", "targetName" (extract the entity name verbatim if targeted, omit for COLLEGE), "parameters", and "weight".
      - "NEEDS_CLARIFICATION": If the rule is valid but missing crucial details (e.g. duration, which faculty). Return a "questions" array of strings.
      - "NO_SUPPORTED_CONSTRAINT": If the user describes a rule not in the allowed codes list.
      - "INVALID_OUTPUT": If the input makes no sense for scheduling.

      Never guess the actual MongoDB Object IDs. Just extract the targetName exactly as written (e.g. "Prof. Patil").
    `;

    const modelName = getConstraintModel();
    try {
      const response = await this.ai.models.generateContent({
        model: modelName,
        contents: naturalLanguage,
        config: {
          systemInstruction: systemPrompt,
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              status: {
                type: 'STRING',
                enum: ['PROPOSAL', 'NEEDS_CLARIFICATION', 'NO_SUPPORTED_CONSTRAINT', 'INVALID_OUTPUT'],
              },
              constraint: {
                type: 'OBJECT',
                properties: {
                  code: { type: 'STRING' },
                  type: { type: 'STRING', enum: ['HARD', 'SOFT'] },
                  scope: { type: 'STRING' },
                  targetName: { type: 'STRING' },
                  parameters: { type: 'OBJECT' },
                  weight: { type: 'INTEGER' },
                },
              },
              questions: {
                type: 'ARRAY',
                items: { type: 'STRING' },
              },
            },
            required: ['status'],
          },
        },
      });

      const parsed = JSON.parse(String(response.text || '').replace(/```json|```/g, '').trim());

      if (parsed.status === 'PROPOSAL' && parsed.constraint) {
        if (!parsed.constraint.name && registry[parsed.constraint.code]) {
          parsed.constraint.name = registry[parsed.constraint.code].name;
        }
        if (parsed.constraint.targetName) {
          const resolved = await this.resolveEntityLocally(parsed.constraint.scope, parsed.constraint.targetName);

          if (resolved.status === 'ENTITY_AMBIGUOUS') {
            return {
              status: 'ENTITY_AMBIGUOUS',
              message: `The name "${parsed.constraint.targetName}" is ambiguous.`,
              matches: resolved.matches,
            };
          } else if (resolved.status === 'NOT_FOUND') {
            return {
              status: 'NEEDS_CLARIFICATION',
              questions: [`Could not find any ${parsed.constraint.scope} matching "${parsed.constraint.targetName}". Please verify the name.`],
            };
          } else {
            parsed.constraint.target = resolved.target;
            delete parsed.constraint.targetName;
          }
        }
      }

      recordGeminiSuccess('constraint_parse', modelName);
      return parsed;
    } catch (error) {
      const aiError = classifyGeminiError(error, 'GEMINI_MODEL');
      console.error('Gemini parsing error, falling back to rule-based parser:', aiError.code);
      return this.parseLocallyFallback(naturalLanguage, {
        notice: `AI unavailable, using rule-based parser: ${aiError.message}`,
        aiError,
      });
    }
  }

  async resolveEntityLocally(scope, name) {
    if (scope === 'FACULTY') {
      const escaped = String(name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const matches = await Faculty.find({ name: { $regex: new RegExp(escaped, 'i') } }).lean();

      if (matches.length === 0) return { status: 'NOT_FOUND' };
      if (matches.length > 1) {
        return {
          status: 'ENTITY_AMBIGUOUS',
          matches: matches.map((m) => ({ id: m._id, name: m.name })),
        };
      }
      return { status: 'RESOLVED', target: { facultyId: matches[0]._id } };
    }
    return { status: 'RESOLVED', target: {} };
  }
}

module.exports = new GeminiConstraintService();
