import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../mocks/server';
import { AuthContext } from '../context/AuthContext';
import UpdateWizard from '../pages/UpdateWizard';

vi.mock('../components/Scheduler/TimetableReviewEditor', () => ({
  default: ({ timetableId }) => (
    <div data-testid="mock-review-editor">Editing Timetable {timetableId}</div>
  ),
}));

describe('Phase G: UpdateWizard Flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('walks through Context -> Load Published (Draft v+1) -> Edit -> Validate (with Impact Report link) -> Submit', async () => {
    let validateAttempts = 0;

    server.use(
      http.get('/api/wizard-sessions', () => HttpResponse.json(null)),
      http.get('/api/wizard-sessions/:type', () => HttpResponse.json(null)),
      http.put('/api/wizard-sessions/UPDATE', async ({ request }) => {
        const body = await request.json();
        return HttpResponse.json({ _id: 'ws-upd-1', type: 'UPDATE', ...body });
      }),
      http.post('/api/wizard-sessions', async ({ request }) => {
        const body = await request.json();
        return HttpResponse.json({ _id: 'ws-upd-1', ...body });
      }),
      http.get('/api/academic/years', () => HttpResponse.json([{ _id: 'yr1', name: '2026-27' }])),
      http.get('/api/academic/semesters', () =>
        HttpResponse.json([{ _id: 'sem1', name: 'Sem 5', academicYearId: 'yr1' }])
      ),
      http.get('/api/academic/departments', () =>
        HttpResponse.json([{ _id: 'dept1', name: 'Computer Science', code: 'CSE' }])
      ),
      http.get('/api/academic/divisions', () =>
        HttpResponse.json([{ _id: 'div1', name: 'Div A', year: '3rd Year', departmentId: 'dept1', semesterId: 'sem1' }])
      ),
      http.get('/api/scheduler/timetables', () =>
        HttpResponse.json({
          items: [
            {
              _id: 'tt-pub-v1',
              status: 'PUBLISHED',
              version: 1,
              academicContext: {
                departmentId: { _id: 'dept1', name: 'Computer Science' },
                semesterId: { _id: 'sem1', name: 'Sem 5' },
                divisionIds: [{ _id: 'div1', name: 'Div A' }],
              },
              entries: [{ _id: 'e1' }],
            },
          ],
        })
      ),
      http.post('/api/scheduler/timetables/tt-pub-v1/create-draft', () =>
        HttpResponse.json({ _id: 'tt-draft-v2', status: 'DRAFT', version: 2 }, { status: 201 })
      ),
      http.post('/api/scheduler/timetables/tt-draft-v2/validate', () => {
        validateAttempts += 1;
        if (validateAttempts === 1) {
          return HttpResponse.json({
            isValid: false,
            nodeValid: false,
            solverFeasible: false,
            needsImpactReport: true,
            errors: [{ code: 'FACULTY_CLASH', message: 'Conflicts with published ECE timetable' }],
          });
        }
        return HttpResponse.json({
          isValid: true,
          nodeValid: true,
          solverFeasible: true,
          needsImpactReport: false,
          errors: [],
          timetable: { _id: 'tt-draft-v2', status: 'VALIDATED', version: 2 },
        });
      }),
      http.post('/api/scheduler/timetables/tt-draft-v2/request-approval', () =>
        HttpResponse.json({ _id: 'tt-draft-v2', status: 'APPROVAL_REQUESTED', version: 2 })
      )
    );

    render(
      <AuthContext.Provider value={{ role: 'ADMIN', user: { name: 'Admin' }, isAuthenticated: true }}>
        <MemoryRouter initialEntries={['/timetables/update']}>
          <Routes>
            <Route path="/timetables/update" element={<UpdateWizard />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    );

    // Step 1: Context
    await waitFor(() => {
      expect(screen.getByLabelText(/Academic Year/i)).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/Academic Year/i), { target: { value: 'yr1' } });
    fireEvent.change(screen.getByLabelText(/Semester/i), { target: { value: 'sem1' } });
    fireEvent.change(screen.getByLabelText(/Department/i), { target: { value: 'dept1' } });

    await waitFor(() => {
      expect(screen.getByText('Div A')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('Div A'));
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));

    // Step 2: Load Published & create draft v2
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Create Draft v2 & Edit/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Create Draft v2 & Edit/i }));

    // Step 3: Edit Draft
    await waitFor(() => {
      expect(screen.getByTestId('mock-review-editor')).toHaveTextContent('Editing Timetable tt-draft-v2');
    });
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));

    // Step 4: Validate (first attempt fails & shows Open Impact Report)
    await waitFor(() => {
      expect(screen.getByText(/Validation Issues Detected/i)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /Open Impact Report/i })).toHaveAttribute(
        'href',
        '/impact-report?timetableId=tt-draft-v2'
      );
    });

    // Re-run validation -> passes
    fireEvent.click(screen.getByRole('button', { name: /Re-run Validation/i }));
    await waitFor(() => {
      expect(screen.getByText(/Draft Validated & Solver-Feasible/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));

    // Step 5: Submit
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Submit for Approval/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Submit for Approval/i }));
    await waitFor(() => {
      expect(screen.getByText(/Approval requested for Draft v2!/i)).toBeInTheDocument();
    });
  });
});
