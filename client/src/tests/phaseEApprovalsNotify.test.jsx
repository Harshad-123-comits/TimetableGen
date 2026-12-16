import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../mocks/server';
import { AuthContext } from '../context/AuthContext';
import Approvals from '../pages/Approvals';
import NotificationBell from '../components/common/NotificationBell';
import MyTimetable from '../pages/MyTimetable';

describe('Phase E: Approvals Queue, NotificationBell & Faculty MyTimetable', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders Approvals queue with side-by-side diff and mandatory rejection reason', async () => {
    let rejectedBody = null;
    server.use(
      http.get('/api/scheduler/timetables', () =>
        HttpResponse.json({
          items: [
            {
              _id: 'tt-app-1',
              status: 'APPROVAL_REQUESTED',
              version: 2,
              academicContext: {
                departmentId: { _id: 'd1', name: 'CSE' },
                semesterId: { _id: 's1', name: 'Sem 5' },
                divisionIds: [{ _id: 'div1', name: 'Div A' }],
              },
              entries: [{ sessionId: 's1' }],
            },
          ],
          total: 1,
        })
      ),
      http.get('/api/scheduler/timetables/tt-app-1/review-diff', () =>
        HttpResponse.json({
          timetable: { _id: 'tt-app-1', version: 2 },
          previousTimetable: { _id: 'tt-old', version: 1 },
          diff: [
            { sessionId: 's1', subjectName: 'OS (CS501)', before: 'Monday P1', after: 'Tuesday P1', changeType: 'MOVED' },
          ],
        })
      ),
      http.post('/api/scheduler/timetables/tt-app-1/reject', async ({ request }) => {
        rejectedBody = await request.json();
        return HttpResponse.json({ _id: 'tt-app-1', status: 'REJECTED' });
      })
    );

    render(
      <AuthContext.Provider value={{ role: 'HOD', user: { name: 'HOD' }, isAuthenticated: true }}>
        <MemoryRouter>
          <Approvals />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/CSE — Sem 5/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Compare & Review/i }));
    await waitFor(() => {
      expect(screen.getByText('OS (CS501)')).toBeInTheDocument();
      expect(screen.getByText('MOVED')).toBeInTheDocument();
    });

    const rejectButtons = screen.getAllByRole('button', { name: /^Reject$/i });
    fireEvent.click(rejectButtons[0]);

    fireEvent.change(screen.getByLabelText(/Rejection reason/i), { target: { value: 'Avoid Tuesday clash' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit Rejection/i }));

    await waitFor(() => {
      expect(rejectedBody).toEqual({ reason: 'Avoid Tuesday clash', expectedVersion: 2 });
    });
  });

  it('shows unread notifications in NotificationBell and marks read', async () => {
    server.use(
      http.get('/api/notifications', () =>
        HttpResponse.json({
          items: [
            { _id: 'n1', title: 'Timetable Published', message: 'Schedule updated', link: '/my-timetable', read: false },
          ],
          unreadCount: 1,
        })
      ),
      http.patch('/api/notifications/n1/read', () => HttpResponse.json({ _id: 'n1', read: true }))
    );

    render(
      <MemoryRouter>
        <NotificationBell />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('1')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Notifications/i }));
    expect(screen.getByText('Timetable Published')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Mark read/i }));
    await waitFor(() => {
      expect(screen.queryByText('1')).not.toBeInTheDocument();
    });
  });

  it('renders faculty read-only MyTimetable grid with Export PDF button', async () => {
    server.use(
      http.get('/api/scheduler/my-timetable', () =>
        HttpResponse.json({
          faculty: { _id: 'f1', name: 'Dr. Sharma', employeeId: 'CSE01' },
          primaryTimetableId: 'tt-pub-1',
          entries: [
            { sessionId: 's1', subjectId: 'sub1', resourceId: 'res1', divisionId: 'div1', day: 'Monday', startPeriodId: 'P1', periodIds: ['P1'] },
          ],
          configurationSnapshot: {
            days: ['Monday'],
            periods: [{ id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00' }],
          },
        })
      ),
      http.get('/api/config', () => HttpResponse.json(null)),
      http.get('/api/subject', () => HttpResponse.json([{ _id: 'sub1', name: 'Operating Systems' }])),
      http.get('/api/academic/divisions', () => HttpResponse.json([{ _id: 'div1', name: 'Division A' }])),
      http.get('/api/resources', () => HttpResponse.json([{ _id: 'res1', name: 'Room C-101' }]))
    );

    render(
      <AuthContext.Provider value={{ role: 'FACULTY', user: { name: 'Dr. Sharma', facultyId: 'f1' }, isAuthenticated: true }}>
        <MemoryRouter>
          <MyTimetable />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('Operating Systems')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Export PDF/i })).toBeInTheDocument();
    expect(screen.getByText('Room C-101')).toBeInTheDocument();
  });
});
