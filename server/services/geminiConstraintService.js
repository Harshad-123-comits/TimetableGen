const { GoogleGenAI } = require('@google/genai');
const FacultyModule = require('../models/Faculty');
const Faculty = FacultyModule.Faculty || FacultyModule;
// Import registry to get valid codes for the schema
const { registry } = require('./constraintRegistry');

class GeminiConstraintService {
  constructor() {
    this.ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || 'test-key' });
  }

  /**
   * Parse natural language into structured proposal using local entity resolution.
   */
  async parseConstraint(naturalLanguage) {
    if (!process.env.GEMINI_API_KEY) {
      throw new Error('GEMINI_API_KEY is not configured');
    }

    const validCodes = Object.keys(registry);

    const systemPrompt = `
      You are an AI Constraint Parsing Assistant. 
      Your ONLY job is to convert natural language scheduling rules into a specific JSON schema.
      Do not invent new constraints. Only use the allowed constraint codes.

      Allowed codes: ${validCodes.join(', ')}

      Analyze the input and return a JSON object with a single "status" field and corresponding data.
      
      Status options:
      - "PROPOSAL": If you successfully matched a rule. Return the "constraint" object with "code", "type" (HARD/SOFT), "scope", "targetName" (extract the entity name verbatim), "parameters", and "weight".
      - "NEEDS_CLARIFICATION": If the rule is valid but missing crucial details (e.g. duration, which faculty). Return a "questions" array of strings.
      - "NO_SUPPORTED_CONSTRAINT": If the user describes a rule not in the allowed codes list.
      - "INVALID_OUTPUT": If the input makes no sense for scheduling.

      Never guess the actual MongoDB Object IDs. Just extract the targetName exactly as written (e.g. "Prof. Patil").
    `;

    try {
      const response = await this.ai.models.generateContent({
        model: 'gemini-3.6-flash',
        contents: naturalLanguage,
        config: {
          systemInstruction: systemPrompt,
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              status: {
                type: 'STRING',
                enum: ['PROPOSAL', 'NEEDS_CLARIFICATION', 'NO_SUPPORTED_CONSTRAINT', 'INVALID_OUTPUT']
              },
              constraint: {
                type: 'OBJECT',
                properties: {
                  code: { type: 'STRING' },
                  type: { type: 'STRING', enum: ['HARD', 'SOFT'] },
                  scope: { type: 'STRING' },
                  targetName: { type: 'STRING' },
                  parameters: { type: 'OBJECT' },
                  weight: { type: 'INTEGER' }
                }
              },
              questions: {
                type: 'ARRAY',
                items: { type: 'STRING' }
              }
            },
            required: ['status']
          }
        }
      });

      const parsed = JSON.parse(response.text);

      if (parsed.status === 'PROPOSAL' && parsed.constraint && parsed.constraint.targetName) {
        // Perform LOCAL ENTITY RESOLUTION
        const resolved = await this.resolveEntityLocally(parsed.constraint.scope, parsed.constraint.targetName);
        
        if (resolved.status === 'ENTITY_AMBIGUOUS') {
          return {
            status: 'ENTITY_AMBIGUOUS',
            message: `The name "${parsed.constraint.targetName}" is ambiguous.`,
            matches: resolved.matches
          };
        } else if (resolved.status === 'NOT_FOUND') {
          return {
            status: 'NEEDS_CLARIFICATION',
            questions: [`Could not find any ${parsed.constraint.scope} matching "${parsed.constraint.targetName}". Please verify the name.`]
          };
        } else {
          // Success
          parsed.constraint.target = resolved.target;
          delete parsed.constraint.targetName;
        }
      }

      return parsed;

    } catch (error) {
      console.error('Gemini parsing error:', error);
      throw new Error('Failed to parse constraint with AI');
    }
  }

  async resolveEntityLocally(scope, name) {
    if (scope === 'FACULTY') {
      // Basic fuzzy match using regex
      const matches = await Faculty.find({ name: { $regex: new RegExp(name, 'i') } }).lean();
      
      if (matches.length === 0) return { status: 'NOT_FOUND' };
      if (matches.length > 1) {
        return { 
          status: 'ENTITY_AMBIGUOUS', 
          matches: matches.map(m => ({ id: m._id, name: m.name })) 
        };
      }
      return { status: 'RESOLVED', target: { facultyId: matches[0]._id } };
    }
    // Implement other scopes (DEPARTMENT, DIVISION, etc.) as needed
    return { status: 'RESOLVED', target: {} }; 
  }
}

module.exports = new GeminiConstraintService();
