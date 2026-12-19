import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../mocks/server';
import { AuthContext } from '../context/AuthContext';
import NotificationBell from '../components/common/NotificationBell';
import MyTimetable from '../pages/MyTimetable';

describe('Phase E: NotificationBell & Faculty MyTimetable', () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
