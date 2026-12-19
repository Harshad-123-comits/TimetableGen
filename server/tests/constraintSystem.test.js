const mongoose = require('mongoose');
const constraintValidationService = require('../services/constraintValidationService');
const geminiConstraintService = require('../services/geminiConstraintService');
const constraintConflictAnalyzer = require('../services/constraintConflictAnalyzer');

// Mock Faculty for entity resolution
jest.mock('../models/Faculty', () => ({
  find: jest.fn()
}));

const Faculty = require('../models/Faculty');

describe('Constraint System Phase 7 Tests', () => {
  
  describe('Constraint Registry & Validation', () => {
    test('Should reject unknown constraint code', async () => {
      await expect(constraintValidationService.validate({ code: 'UNKNOWN', type: 'HARD', scope: 'COLLEGE' }))
        .rejects.toThrow(/Unknown constraint code: UNKNOWN/);
    });

    test('Should reject invalid scope', async () => {
      await expect(constraintValidationService.validate({ code: 'MAX_CONSECUTIVE_LECTURES', type: 'HARD', scope: 'INVALID_SCOPE' }))
        .rejects.toThrow(/Scope INVALID_SCOPE is not allowed/);
    });

    test('Should reject invalid parameter type', async () => {
      const data = {
        code: 'MAX_CONSECUTIVE_LECTURES',
        type: 'HARD',
        scope: 'FACULTY',
        target: { facultyId: new mongoose.Types.ObjectId() },
        parameters: { maximum: 'two' } // Should be integer
      };
      Faculty.findById = jest.fn().mockResolvedValue({ _id: data.target.facultyId });

      await expect(constraintValidationService.validate(data))
        .rejects.toThrow(/Parameter maximum must be an integer/);
    });

    test('Should validate correct constraints', async () => {
      const data = {
        code: 'MAX_CONSECUTIVE_LECTURES',
        type: 'HARD',
        scope: 'FACULTY',
        target: { facultyId: new mongoose.Types.ObjectId() },
        parameters: { maximum: 3 }
      };
      Faculty.findById = jest.fn().mockResolvedValue({ _id: data.target.facultyId });
      
      const result = await constraintValidationService.validate(data);
      expect(result).toBe(true);
    });
  });

  describe('Conflict Analyzer', () => {
    test('Should detect multiple daily hours constraints for same target', () => {
      const targetId = new mongoose.Types.ObjectId();
      const constraints = [
        { code: 'MAX_FACULTY_DAILY_HOURS', scope: 'FACULTY', enabled: true, target: { facultyId: targetId } },
        { code: 'MAX_FACULTY_DAILY_HOURS', scope: 'FACULTY', enabled: true, target: { facultyId: targetId } }
      ];

      const result = constraintConflictAnalyzer.analyze(constraints);
      expect(result.hasConflicts).toBe(true);
      expect(result.conflicts[0]).toMatch(/Multiple MAX_FACULTY_DAILY_HOURS constraints found/);
    });
  });

  describe('Gemini Constraint Service (Mocked)', () => {
    let mockGenerateContent;
    let originalApiKey;

    beforeAll(() => {
      originalApiKey = process.env.GEMINI_API_KEY;
      process.env.GEMINI_API_KEY = 'test-key';
    });

    afterAll(() => {
      process.env.GEMINI_API_KEY = originalApiKey;
    });

    beforeEach(() => {
      // Mock the gemini generateContent call
      mockGenerateContent = jest.fn();
      geminiConstraintService.ai.models.generateContent = mockGenerateContent;
    });

    test('Should return NEEDS_CLARIFICATION state when Gemini flags ambiguity', async () => {
      mockGenerateContent.mockResolvedValue({
        text: JSON.stringify({
          status: 'NEEDS_CLARIFICATION',
          questions: ['Which faculty member?']
        })
      });

      const result = await geminiConstraintService.parseConstraint('They should get a break');
      expect(result.status).toBe('NEEDS_CLARIFICATION');
      expect(result.questions).toContain('Which faculty member?');
    });

    test('Should return ENTITY_AMBIGUOUS if local resolution finds multiple matches', async () => {
      mockGenerateContent.mockResolvedValue({
        text: JSON.stringify({
          status: 'PROPOSAL',
          constraint: {
            code: 'PREFERRED_END_TIME',
            type: 'SOFT',
            scope: 'FACULTY',
            targetName: 'Patil',
            parameters: { endTime: '15:00' }
          }
        })
      });

      // Mock local DB returning two Patils
      Faculty.find.mockReturnValue({
        lean: jest.fn().mockResolvedValue([
          { _id: '1', name: 'Rajesh Patil' },
          { _id: '2', name: 'Suresh Patil' }
        ])
      });

      const result = await geminiConstraintService.parseConstraint('Patil finishes at 3');
      expect(result.status).toBe('ENTITY_AMBIGUOUS');
      expect(result.matches.length).toBe(2);
    });

    test('Should return successful PROPOSAL and resolve entity', async () => {
      mockGenerateContent.mockResolvedValue({
        text: JSON.stringify({
          status: 'PROPOSAL',
          constraint: {
            code: 'MAX_CONSECUTIVE_LECTURES',
            type: 'HARD',
            scope: 'FACULTY',
            targetName: 'Rajesh',
            parameters: { maximum: 2 }
          }
        })
      });

      // Mock local DB returning one match
      Faculty.find.mockReturnValue({
        lean: jest.fn().mockResolvedValue([
          { _id: '12345', name: 'Rajesh Patil' }
        ])
      });

      const result = await geminiConstraintService.parseConstraint('Rajesh max 2 lectures');
      expect(result.status).toBe('PROPOSAL');
      expect(result.constraint.target.facultyId).toBe('12345');
      expect(result.constraint.targetName).toBeUndefined(); // It should be deleted
    });

    test('Should fall back to local parser instead of failing when Gemini throws', async () => {
      mockGenerateContent.mockRejectedValue(new Error('404 model not found'));
      Faculty.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([]),
        }),
      });

      const result = await geminiConstraintService.parseConstraint('Max 3 consecutive lectures');
      expect(result.status).toBe('PROPOSAL');
      expect(result.constraint.code).toBe('MAX_CONSECUTIVE_LECTURES');
      expect(result.constraint.scope).toBe('COLLEGE');
      expect(result.constraint.parameters.maximum).toBe(3);
      expect(result.fallbackUsed).toBe(true);
      expect(result.aiError?.code).toBe('GEMINI_MODEL_NOT_FOUND');
      expect(result.aiError?.envVar).toBe('GEMINI_MODEL');
      expect(result.notice).toMatch(/AI unavailable, using rule-based parser/i);
    });

    test('Should explicitly report rule-based parser notice when GEMINI_API_KEY is absent', async () => {
      const saved = process.env.GEMINI_API_KEY;
      delete process.env.GEMINI_API_KEY;
      Faculty.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([]),
        }),
      });
      try {
        const result = await geminiConstraintService.parseConstraint('Max 2 consecutive lectures');
        expect(result.status).toBe('PROPOSAL');
        expect(result.fallbackUsed).toBe(true);
        expect(result.notice).toBe('AI unavailable, using rule-based parser');
        expect(mockGenerateContent).not.toHaveBeenCalled();
      } finally {
        process.env.GEMINI_API_KEY = saved;
      }
    });

    test('Should return ENTITY_AMBIGUOUS in parseLocallyFallback when multiple faculty match instead of guessing', async () => {
      Faculty.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([
            { _id: 'f1', name: 'Prof. Rajesh Patil' },
            { _id: 'f2', name: 'Dr. Suresh Patil' },
          ]),
        }),
      });

      const result = await geminiConstraintService.parseLocallyFallback('No more than 2 consecutive lectures for Patil');
      expect(result.status).toBe('ENTITY_AMBIGUOUS');
      expect(result.matches).toHaveLength(2);
      expect(result.matches.map((m) => m.name)).toEqual(['Prof. Rajesh Patil', 'Dr. Suresh Patil']);
    });
  });
});
