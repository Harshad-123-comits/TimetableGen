import { http, HttpResponse } from 'msw';

const BASE_URL = '/api/constraints';

export const handlers = [
  http.get('/api/notifications', () => {
    return HttpResponse.json({ items: [], unreadCount: 0 });
  }),

  http.get(BASE_URL, () => {
    return HttpResponse.json([
      {
        _id: '1',
        code: 'MAX_CONSECUTIVE_LECTURES',
        type: 'HARD',
        scope: 'FACULTY',
        status: 'ACTIVE',
        parameters: { maximum: 3 }
      }
    ]);
  }),

  http.get(`${BASE_URL}/registry`, () => {
    return HttpResponse.json({
      MAX_CONSECUTIVE_LECTURES: {
        code: 'MAX_CONSECUTIVE_LECTURES',
        name: 'Maximum Consecutive Lectures',
        allowedScopes: ['FACULTY'],
        allowedTypes: ['HARD', 'SOFT'],
        parameters: { maximum: { type: 'integer', required: true } }
      }
    });
  }),

  http.post(BASE_URL, async ({ request }) => {
    const data = await request.json();
    return HttpResponse.json({ _id: '2', ...data }, { status: 201 });
  }),

  http.put(`${BASE_URL}/:id`, async ({ request, params }) => {
    const data = await request.json();
    return HttpResponse.json({ _id: params.id, ...data });
  }),

  http.delete(`${BASE_URL}/:id`, () => {
    return HttpResponse.json({ message: 'Deleted' });
  }),

  http.patch(`${BASE_URL}/:id/status`, async ({ request, params }) => {
    const { status } = await request.json();
    return HttpResponse.json({ _id: params.id, status });
  }),

  http.post(`${BASE_URL}/ai/parse`, async ({ request }) => {
    const { naturalLanguage } = await request.json();
    
    if (naturalLanguage.includes('break')) {
      return HttpResponse.json({
        status: 'NEEDS_CLARIFICATION',
        questions: ['Which faculty member?']
      });
    }

    if (naturalLanguage.includes('Patil')) {
      return HttpResponse.json({
        status: 'ENTITY_AMBIGUOUS',
        matches: [{ id: '1', name: 'Rajesh Patil' }, { id: '2', name: 'Suresh Patil' }]
      });
    }

    if (naturalLanguage.includes('unsupported')) {
      return HttpResponse.json({ status: 'NO_SUPPORTED_CONSTRAINT' });
    }

    if (naturalLanguage.includes('error')) {
      return new HttpResponse(JSON.stringify({ message: 'Invalid output' }), { status: 500 });
    }

    return HttpResponse.json({
      status: 'PROPOSAL',
      constraint: {
        code: 'MAX_CONSECUTIVE_LECTURES',
        type: 'HARD',
        scope: 'FACULTY',
        target: { facultyId: '123' },
        parameters: { maximum: 2 }
      }
    });
  })
];
