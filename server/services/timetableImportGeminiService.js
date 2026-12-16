const { GoogleGenAI } = require('@google/genai');

async function generateImportProposal(ocrResult) {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || 'mock-key' });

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
            divisionReference: { type: 'OBJECT', properties: { text: { type: 'STRING' } } }
          }
        }
      },
      unresolvedEntities: { type: 'ARRAY', items: { type: 'STRING' } },
      warnings: { type: 'ARRAY', items: { type: 'STRING' } }
    },
    required: ['status', 'days', 'periods', 'entries', 'unresolvedEntities', 'warnings']
  };

  const prompt = `
  You are an expert at extracting structured college timetables from OCR text.
  Extract the timetable layout, days, time periods, and class sessions.
  Return ONLY a valid JSON object matching the schema.
  Do not invent MongoDB ObjectIds.
  
  OCR Text:
  ${JSON.stringify(ocrResult, null, 2)}
  `;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.6-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: schema,
      }
    });

    const resultText = response.text();
    return JSON.parse(resultText);
  } catch (error) {
    console.error('Gemini API Error:', error);
    throw new Error('Failed to generate import proposal from Gemini');
  }
}

module.exports = {
  generateImportProposal
};
