import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../mocks/server';
import { AuthContext } from '../context/AuthContext';
import WeeklyWizard from '../pages/WeeklyWizard';
import { AppShell } from '../App';

describe('Phase A: WizardShell, ContextSelector & Role Grouped Navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('validates step 1 in WeeklyWizard, persists WizardSession, and restores progress on reload', async () => {
    let savedSession = null;

    server.use(
      http.get('/api/wizard-sessions', () => HttpResponse.json(savedSession)),
      http.get('/api/wizard-sessions/:id', () =>
        savedSession ? HttpResponse.json(savedSession) : HttpResponse.json({ message: 'Not found' }, { status: 404 })
      ),
      http.put('/api/wizard-sessions/WEEKLY', async ({ request }) => {
        const body = await request.json();
        savedSession = {
          _id: 'ws123',
          type: 'WEEKLY',
          currentStep: body.currentStep || 1,
          context: body.context || {},
          stepData: body.stepData || {},
          status: 'IN_PROGRESS',
        };
        return HttpResponse.json(savedSession);
      }),
      http.get('/api/academic/years', () => HttpResponse.json([{ _id: 'y1', name: '2026-27' }])),
      http.get('/api/academic/semesters', () =>
        HttpResponse.json([{ _id: 's1', name: 'Sem 5', academicYearId: 'y1' }])
      ),
      http.get('/api/academic/departments', () =>
        HttpResponse.json([{ _id: 'd1', name: 'Computer Science', code: 'CSE' }])
      ),
      http.get('/api/academic/divisions', () =>
        HttpResponse.json([
          { _id: 'div1', name: 'Division A', year: '3rd Year', departmentId: 'd1', semesterId: 's1' },
          { _id: 'div2', name: 'Division B', year: '3rd Year', departmentId: 'd1', semesterId: 's1' },
        ])
      ),
      http.post('/api/scheduler/context-summary', () =>
        HttpResponse.json({
          configuration: { name: 'Demo', workingDays: ['Monday'], periodCount: 4, breakCount: 1 },
          divisions: [{ _id: 'div1', name: 'Division A', batches: [] }],
          subjects: [],
          sessionCount: 0,
          faculty: [],
          resources: [],
          fixedTimetables: [],
        })
      )
    );

    const { unmount } = render(
      <AuthContext.Provider value={{ role: 'ADMIN', user: { name: 'Admin' }, isAuthenticated: true }}>
        <MemoryRouter initialEntries={['/timetables/weekly/new']}>
          <WeeklyWizard />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/Academic Year/i)).toBeInTheDocument();
    });

    // Clicking Next before selecting context shows validation error
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Academic Year/i);

    // Select context
    fireEvent.change(screen.getByLabelText(/Academic Year/i), { target: { value: 'y1' } });
    fireEvent.change(screen.getByLabelText(/Semester/i), { target: { value: 's1' } });
    fireEvent.change(screen.getByLabelText(/Department/i), { target: { value: 'd1' } });

    await waitFor(() => {
      expect(screen.getByText('Division A')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Division A'));
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));

    await waitFor(() => {
      expect(screen.getByText('Stored Master Data Summary')).toBeInTheDocument();
    });

    expect(savedSession?.currentStep).toBe(2);
    expect(savedSession?.context?.divisionIds).toEqual(['div1']);

    // Simulate page refresh / re-mount with URL params ?step=2&ctx=ws123
    unmount();
    render(
      <AuthContext.Provider value={{ role: 'ADMIN', user: { name: 'Admin' }, isAuthenticated: true }}>
        <MemoryRouter initialEntries={['/timetables/weekly/new?step=2&ctx=ws123']}>
          <WeeklyWizard />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('Stored Master Data Summary')).toBeInTheDocument();
      expect(screen.getByText(/1 Division\(s\)/i)).toBeInTheDocument();
    });
  });

  it('shows empty state link to Master Data when no divisions exist', async () => {
    server.use(
      http.get('/api/wizard-sessions', () => HttpResponse.json(null)),
      http.get('/api/academic/years', () => HttpResponse.json([{ _id: 'y1', name: '2026-27' }])),
      http.get('/api/academic/semesters', () =>
        HttpResponse.json([{ _id: 's1', name: 'Sem 5', academicYearId: 'y1' }])
      ),
      http.get('/api/academic/departments', () =>
        HttpResponse.json([{ _id: 'd1', name: 'CSE', code: 'CSE' }])
      ),
      http.get('/api/academic/divisions', () => HttpResponse.json([]))
    );

    render(
      <AuthContext.Provider value={{ role: 'ADMIN', user: { name: 'Admin' }, isAuthenticated: true }}>
        <MemoryRouter initialEntries={['/timetables/weekly/new']}>
          <WeeklyWizard />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/Academic Year/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Academic Year/i), { target: { value: 'y1' } });
    fireEvent.change(screen.getByLabelText(/Semester/i), { target: { value: 's1' } });
    fireEvent.change(screen.getByLabelText(/Department/i), { target: { value: 'd1' } });

    await waitFor(() => {
      expect(screen.getByText(/No divisions yet/i)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /Go to Master Data/i })).toHaveAttribute('href', '/master-data');
    });
  });

  it('shows role-appropriate grouped sidebar for ADMIN without legacy Approvals or Exam links', async () => {
    server.use(
      http.get('/api/dashboard/summary', () =>
        HttpResponse.json({
          counts: {},
          latestTimetables: [],
          myDrafts: [],
          latestPublished: [],
          activeWizardSessions: [],
        })
      )
    );

    render(
      <AuthContext.Provider
        value={{ role: 'ADMIN', user: { name: 'System Admin', role: 'ADMIN' }, isAuthenticated: true, logout: vi.fn() }}
      >
        <MemoryRouter initialEntries={['/']}>
          <AppShell />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getAllByRole('link', { name: 'Master Data' }).length).toBeGreaterThan(0);
    });
    expect(screen.getAllByText('Weekly Timetable').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Update Existing').length).toBeGreaterThan(0);
    expect(screen.getByText('Import Existing')).toBeInTheDocument();
    expect(screen.getByText('User Management')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Approvals' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Exam Timetable/i)).not.toBeInTheDocument();
  });
});
