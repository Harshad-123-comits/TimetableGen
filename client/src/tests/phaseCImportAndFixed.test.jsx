import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../mocks/server';
import { AuthContext } from '../context/AuthContext';
import Import from '../pages/Import';
import Timetables from '../pages/Timetables';

describe('Phase C: CSV/Manual Import & Fixed Timetable Badges', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('supports switching to CSV Upload and submitting as External Fixed Occupancy', async () => {
    let submittedPayload = null;
    server.use(
      http.get('/api/academic/departments', () => HttpResponse.json([{ _id: 'd1', name: 'CSE' }])),
      http.get('/api/academic/semesters', () => HttpResponse.json([{ _id: 's1', name: 'Sem 5' }])),
      http.get('/api/academic/divisions', () => HttpResponse.json([{ _id: 'div1', name: 'Div A', departmentId: 'd1', semesterId: 's1' }])),
      http.get('/api/subject', () => HttpResponse.json([])),
      http.get('/api/faculty', () => HttpResponse.json([])),
      http.get('/api/resources', () => HttpResponse.json([])),
      http.get('/api/config', () => HttpResponse.json({ workingDays: ['Monday'], periods: [] })),
      http.post('/api/import/csv', async ({ request }) => {
        submittedPayload = await request.json();
        return HttpResponse.json({ _id: 'tt-fixed', status: 'EXTERNAL_FIXED', isFixed: true }, { status: 201 });
      })
    );

    render(
      <AuthContext.Provider value={{ role: 'ADMIN', user: { name: 'Admin' }, isAuthenticated: true }}>
        <MemoryRouter>
          <Import />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('CSV Upload')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'CSV Upload' }));
    expect(screen.getByRole('button', { name: /Download CSV Template/i })).toBeInTheDocument();

    const selects = screen.getAllByRole('combobox');
    fireEvent.change(selects[0], { target: { value: 'd1' } });
    fireEvent.change(selects[1], { target: { value: 's1' } });

    fireEvent.change(screen.getByLabelText(/Paste CSV Content/i), {
      target: { value: 'day,startPeriod,subjectCode,facultyEmployeeId,roomCode\nMonday,P1,CS301,EMP01,R101' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Import CSV as Fixed Occupancy/i }));

    await waitFor(() => {
      expect(submittedPayload).not.toBeNull();
    });
    expect(submittedPayload.asFixed).toBe(true);
    expect(submittedPayload.csvText).toContain('CS301');
  });

  it('displays FIXED badge and hides lifecycle actions for EXTERNAL_FIXED timetables', async () => {
    server.use(
      http.get('/api/academic/departments', () => HttpResponse.json([{ _id: 'd1', name: 'CSE' }])),
      http.get('/api/academic/semesters', () => HttpResponse.json([{ _id: 's1', name: 'Sem 5' }])),
      http.get('/api/scheduler/timetables', () =>
        HttpResponse.json({
          items: [
            {
              _id: 'tt-fixed-1',
              status: 'EXTERNAL_FIXED',
              isFixed: true,
              version: 1,
              academicContext: {
                departmentId: { _id: 'd1', name: 'CSE' },
                semesterId: { _id: 's1', name: 'Sem 5' },
                divisionIds: [{ _id: 'div1', name: 'Div A' }],
              },
              entries: [],
            },
          ],
          total: 1,
          page: 1,
          limit: 10,
          totalPages: 1,
        })
      )
    );

    render(
      <AuthContext.Provider value={{ role: 'ADMIN', user: { name: 'Admin' }, isAuthenticated: true }}>
        <MemoryRouter>
          <Timetables />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('FIXED')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Request Approval/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Create Draft/i })).not.toBeInTheDocument();
  });
});
