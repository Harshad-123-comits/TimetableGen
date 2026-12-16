import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../mocks/server';
import { AuthContext } from '../context/AuthContext';
import WeeklyWizard from '../pages/WeeklyWizard';

describe('Phase D: WeeklyWizard Summary, AI Constraints, Pre-check, Generate & Review', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows Data Summary, AI Constraint preview-then-confirm, Pre-check blocking errors, and Review Lock/AI Edit', async () => {
    const wsId = '6b22d1000000000000000001';
    let savedSession = {
      _id: wsId,
      type: 'WEEKLY',
      currentStep: 2,
      context: { academicYearId: 'y1', semesterId: 's1', departmentId: 'd1', divisionIds: ['div1'] },
      stepData: { timetableId: 'tt-d1' },
      status: 'IN_PROGRESS',
    };

    let precheckCall = 0;
    let lockedState = false;
    let appliedAiEdit = false;

    server.use(
      http.get('/api/wizard-sessions', () => HttpResponse.json(savedSession)),
      http.get('/api/wizard-sessions/:id', () => HttpResponse.json(savedSession)),
      http.put('/api/wizard-sessions/WEEKLY', async ({ request }) => {
        const body = await request.json();
        savedSession = { ...savedSession, ...body };
        return HttpResponse.json(savedSession);
      }),
      http.post('/api/scheduler/context-summary', () =>
        HttpResponse.json({
          configuration: { name: 'Demo College', workingDays: ['Monday'], periodCount: 4, breakCount: 1 },
          divisions: [{ _id: 'div1', name: 'Division A', batches: [] }],
          subjects: [{ _id: 'sub1', name: 'Algorithms', code: 'CS301', type: 'THEORY', requiredPeriodsPerWeek: 2, periodsPerSession: 1, eligibleFacultyCount: 1 }],
          sessionCount: 2,
          faculty: [{ _id: 'fac1', name: 'Dr. Sharma' }],
          resources: [{ _id: 'res1', name: 'Room 101' }],
          fixedTimetables: [],
        })
      ),
      http.get('/api/constraints', () => HttpResponse.json([])),
      http.post('/api/constraints/ai/parse', () =>
        HttpResponse.json({
          status: 'PROPOSAL',
          constraint: {
            code: 'MAX_CONSECUTIVE_LECTURES',
            type: 'HARD',
            scope: 'FACULTY',
            target: { facultyId: 'fac1' },
            parameters: { maximum: 2 },
            weight: 5,
          },
        })
      ),
      http.post('/api/constraints/preview-impact', () =>
        HttpResponse.json({
          supportedBySolver: true,
          hasConflicts: false,
          conflicts: [],
          affectedSessionCount: 2,
          humanSummary: 'Maximum Consecutive Lectures (HARD, scope: FACULTY)',
        })
      ),
      http.post('/api/constraints', async ({ request }) => {
        const body = await request.json();
        return HttpResponse.json({ _id: 'c1', ...body, status: 'PENDING_REVIEW' }, { status: 201 });
      }),
      http.patch('/api/constraints/:id/status', () => HttpResponse.json({ _id: 'c1', status: 'ACTIVE' })),
      http.post('/api/scheduler/precheck', () => {
        precheckCall += 1;
        if (precheckCall === 1) {
          return HttpResponse.json({
            canGenerate: false,
            errors: [
              {
                severity: 'ERROR',
                code: 'NO_ELIGIBLE_FACULTY',
                message: 'Subject CS301 has no eligible faculty.',
                suggestedFix: 'Assign faculty',
                link: '/subjects',
              },
            ],
            warnings: [],
            items: [],
          });
        }
        return HttpResponse.json({ canGenerate: true, errors: [], warnings: [], items: [] });
      }),
      http.get('/api/config', () =>
        HttpResponse.json({
          workingDays: ['Monday', 'Tuesday'],
          periods: [
            { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', type: 'TEACHING' },
            { id: 'P2', name: 'P2', startTime: '10:00', endTime: '11:00', type: 'TEACHING' },
          ],
        })
      ),
      http.get('/api/academic/divisions', () => HttpResponse.json([{ _id: 'div1', name: 'Division A' }])),
      http.get('/api/academic/batches', () => HttpResponse.json([])),
      http.get('/api/subject', () => HttpResponse.json([{ _id: 'sub1', name: 'Algorithms', code: 'CS301' }])),
      http.get('/api/faculty', () => HttpResponse.json([{ _id: 'fac1', name: 'Dr. Sharma' }])),
      http.get('/api/resources', () => HttpResponse.json([{ _id: 'res1', name: 'Room 101' }])),
      http.get('/api/scheduler/timetables/tt-d1', () =>
        HttpResponse.json({
          _id: 'tt-d1',
          status: 'OPTIMAL',
          version: 1,
          entries: [
            {
              sessionId: 'sess1',
              subjectId: 'sub1',
              facultyId: 'fac1',
              resourceId: 'res1',
              divisionId: 'div1',
              day: 'Monday',
              startPeriodId: 'P1',
              periodIds: ['P1'],
              locked: lockedState,
            },
          ],
        })
      ),
      http.patch('/api/scheduler/timetables/tt-d1/lock', async ({ request }) => {
        const body = await request.json();
        lockedState = body.locked;
        return HttpResponse.json({
          _id: 'tt-d1',
          status: 'OPTIMAL',
          version: 2,
          entries: [
            {
              sessionId: 'sess1',
              subjectId: 'sub1',
              facultyId: 'fac1',
              resourceId: 'res1',
              divisionId: 'div1',
              day: 'Monday',
              startPeriodId: 'P1',
              periodIds: ['P1'],
              locked: lockedState,
            },
          ],
        });
      }),
      http.post('/api/scheduler/timetables/tt-d1/ai-edit-preview', () =>
        HttpResponse.json({
          parseResult: { status: 'PROPOSAL' },
          proposal: { code: 'PREFERRED_END_TIME', type: 'SOFT', scope: 'FACULTY' },
          supportedBySolver: true,
          status: 'OPTIMAL',
          diff: [{ sessionId: 'sess1', subjectName: 'Algorithms (CS301)', before: 'Monday P1', after: 'Tuesday P1' }],
          previewEntries: [
            {
              sessionId: 'sess1',
              subjectId: 'sub1',
              facultyId: 'fac1',
              resourceId: 'res1',
              divisionId: 'div1',
              day: 'Tuesday',
              startPeriodId: 'P1',
              periodIds: ['P1'],
              locked: lockedState,
            },
          ],
        })
      ),
      http.post('/api/scheduler/timetables/tt-d1/ai-edit-apply', () => {
        appliedAiEdit = true;
        return HttpResponse.json({
          _id: 'tt-d1',
          status: 'DRAFT',
          version: 3,
          entries: [
            {
              sessionId: 'sess1',
              subjectId: 'sub1',
              facultyId: 'fac1',
              resourceId: 'res1',
              divisionId: 'div1',
              day: 'Tuesday',
              startPeriodId: 'P1',
              periodIds: ['P1'],
              locked: lockedState,
            },
          ],
        });
      })
    );

    render(
      <AuthContext.Provider value={{ role: 'ADMIN', user: { name: 'Admin' }, isAuthenticated: true }}>
        <MemoryRouter initialEntries={[`/timetables/weekly/new?step=2&ctx=${wsId}`]}>
          <WeeklyWizard />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    // Step 2: Data Summary
    await waitFor(() => {
      expect(screen.getByText('Stored Master Data Summary')).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: /Edit in Master Data/i })).toHaveAttribute('href', '/master-data');

    // Go to Step 3: Constraints
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    await waitFor(() => {
      expect(screen.getByLabelText(/Add Constraint via AI/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Add Constraint via AI/i), {
      target: { value: 'Dr. Sharma max 2 consecutive lectures' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Preview Rule/i }));

    await waitFor(() => {
      expect(screen.getByText('Supported by Solver')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Save Constraint/i }));

    // Go to Step 4: Pre-check (blocking error first, then re-run passes)
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    await waitFor(() => {
      expect(screen.getByText('Pre-check Found Blocking Errors')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Resolve all pre-check ERRORs/i);

    fireEvent.click(screen.getByRole('button', { name: /Re-run Pre-check/i }));
    await waitFor(() => {
      expect(screen.getByText('Pre-check Passed')).toBeInTheDocument();
    });

    // Jump to Review step (since timetableId is already in stepData)
    fireEvent.click(screen.getByRole('button', { name: /6\s*Review/i }));

    await waitFor(() => {
      expect(screen.getByText('Algorithms')).toBeInTheDocument();
    });

    // Lock session
    fireEvent.click(screen.getByRole('button', { name: /Lock Algorithms/i }));
    await waitFor(() => {
      expect(screen.getByText('Locked')).toBeInTheDocument();
    });

    // AI edit preview + apply
    fireEvent.change(screen.getByLabelText(/AI edit instruction/i), {
      target: { value: 'Move to Tuesday' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Preview AI Edit/i }));

    await waitFor(() => {
      expect(screen.getByText('Tuesday P1')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Confirm & Apply/i }));
    await waitFor(() => {
      expect(appliedAiEdit).toBe(true);
    });
  });
});
