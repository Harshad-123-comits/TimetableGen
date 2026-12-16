import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../mocks/server';
import { AuthContext } from '../context/AuthContext';
import Timetables from '../pages/Timetables';
import Scheduler from '../pages/Scheduler';

describe('Phase 4: Timetables List, ExpectedVersion 409 Handling & Multi-View Scheduler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders Timetables list, sends expectedVersion on approve, and shows 409 conflict reload banner', async () => {
    let receivedVersion = null;
    server.use(
      http.get('/api/academic/departments', () => HttpResponse.json([{ _id: 'd1', name: 'CSE' }])),
      http.get('/api/academic/semesters', () => HttpResponse.json([{ _id: 's1', name: 'Sem 1' }])),
      http.get('/api/scheduler/timetables', () =>
        HttpResponse.json({
          items: [
            {
              _id: 'tt1',
              status: 'APPROVAL_REQUESTED',
              version: 3,
              academicContext: {
                departmentId: { _id: 'd1', name: 'CSE' },
                semesterId: { _id: 's1', name: 'Sem 1' },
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
      ),
      http.post('/api/scheduler/timetables/tt1/approve', async ({ request }) => {
        const body = await request.json();
        receivedVersion = body.expectedVersion;
        return HttpResponse.json({ message: 'TIMETABLE_CHANGED' }, { status: 409 });
      })
    );

    render(
      <AuthContext.Provider value={{ role: 'ADMIN', user: { name: 'Admin' }, isAuthenticated: true }}>
        <MemoryRouter>
          <Timetables />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/CSE — Sem 1/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Approve/i }));

    await waitFor(() => {
      expect(receivedVersion).toBe(3);
      expect(screen.getByRole('alert')).toHaveTextContent(/changed while you were viewing it/i);
    });
  });

  it('supports switching between Division, Faculty, and Room views in Scheduler', async () => {
    server.use(
      http.get('/api/config', () =>
        HttpResponse.json({
          workingDays: ['Monday'],
          periods: [{ id: 'P1', name: 'P1', type: 'TEACHING', startTime: '09:00', endTime: '10:00' }],
        })
      ),
      http.get('/api/academic/semesters', () => HttpResponse.json([{ _id: 'sem1', name: 'Sem 1' }])),
      http.get('/api/academic/divisions', () => HttpResponse.json([{ _id: 'div1', name: 'Div A' }])),
      http.get('/api/subject', () =>
        HttpResponse.json([
          { _id: 'sub1', name: 'Algorithms' },
          { _id: 'sub2', name: 'Databases' },
        ])
      ),
      http.get('/api/faculty', () =>
        HttpResponse.json([
          { _id: 'fac1', name: 'Prof Alpha' },
          { _id: 'fac2', name: 'Prof Beta' },
        ])
      ),
      http.get('/api/resources', () => HttpResponse.json([{ _id: 'res1', name: 'Room 101' }])),
      http.get('/api/academic/batches', () => HttpResponse.json([])),
      http.get('/api/scheduler/timetables/tt99', () =>
        HttpResponse.json({
          _id: 'tt99',
          status: 'DRAFT',
          version: 1,
          entries: [
            { sessionId: 's1', subjectId: 'sub1', facultyId: 'fac1', resourceId: 'res1', divisionId: 'div1', day: 'Monday', startPeriodId: 'P1', periodIds: ['P1'] },
            { sessionId: 's2', subjectId: 'sub2', facultyId: 'fac2', resourceId: 'res1', divisionId: 'div1', day: 'Monday', startPeriodId: 'P1', periodIds: ['P1'] },
          ],
        })
      )
    );

    render(
      <AuthContext.Provider value={{ role: 'ADMIN', user: { name: 'Admin' }, isAuthenticated: true }}>
        <MemoryRouter initialEntries={['/scheduler?id=tt99']}>
          <Scheduler />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('Algorithms')).toBeInTheDocument();
      expect(screen.getByText('Databases')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /faculty/i }));
    fireEvent.change(screen.getByLabelText(/Filter view entity/i), { target: { value: 'fac1' } });

    expect(screen.getByText('Algorithms')).toBeInTheDocument();
    expect(screen.queryByText('Databases')).not.toBeInTheDocument();
  });
});
