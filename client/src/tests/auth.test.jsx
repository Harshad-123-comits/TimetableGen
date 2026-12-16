import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../mocks/server';
import App from '../App';

describe('Phase 1: Client Auth, ProtectedRoute, Role Sidebar & 401 Redirect', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.pushState({}, '', '/');
    vi.clearAllMocks();
  });

  it('redirects unauthenticated users to /login and supports sign in', async () => {
    server.use(
      http.get('/api/auth/bootstrap-status', () => HttpResponse.json({ needsBootstrap: false })),
      http.post('/api/auth/login', async ({ request }) => {
        const body = await request.json();
        if (body.email === 'admin@college.edu' && body.password === 'Admin123!') {
          return HttpResponse.json({
            _id: 'u1',
            name: 'Admin User',
            email: 'admin@college.edu',
            role: 'ADMIN',
            token: 'jwt-access-token',
            refreshToken: 'refresh-tok-1',
          });
        }
        return HttpResponse.json(
          { success: false, error: { code: 'INVALID_CREDENTIALS', message: 'Invalid credentials' } },
          { status: 401 }
        );
      }),
      http.post('/api/auth/logout', () => HttpResponse.json({ success: true })),
      http.get('/api/dashboard/summary', () =>
        HttpResponse.json({
          counts: { departments: 2, faculty: 5, subjects: 8, resources: 4, constraints: 1, timetables: 1, publishedTimetables: 1 },
          latestTimetables: [],
        })
      )
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/Sign in to your account/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'admin@college.edu' } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: 'Admin123!' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    });

    expect(localStorage.getItem('token')).toBe('jwt-access-token');
    expect(screen.getByText('User Management')).toBeInTheDocument();
    expect(screen.getAllByText('Master Data').length).toBeGreaterThan(0);
    expect(screen.getByText('Weekly Timetable')).toBeInTheDocument();

    // Logout works cleanly
    fireEvent.click(screen.getByRole('button', { name: /Logout/i }));

    await waitFor(() => {
      expect(screen.getByText(/Sign in to your account/i)).toBeInTheDocument();
    });
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('hides admin/HOD routes from FACULTY role in sidebar', async () => {
    localStorage.setItem('token', 'faculty-token');
    server.use(
      http.get('/api/auth/me', () =>
        HttpResponse.json({
          _id: 'u2',
          name: 'Prof. Sharma',
          email: 'sharma@college.edu',
          role: 'FACULTY',
          facultyId: 'f1',
        })
      ),
      http.get('/api/auth/bootstrap-status', () => HttpResponse.json({ needsBootstrap: false })),
      http.get('/api/dashboard/summary', () =>
        HttpResponse.json({ counts: { departments: 1, faculty: 1, subjects: 1, resources: 1, constraints: 0, timetables: 0, publishedTimetables: 0 }, latestTimetables: [] })
      )
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Prof. Sharma')).toBeInTheDocument();
    });

    expect(screen.getAllByText('My Timetable').length).toBeGreaterThan(0);
    expect(screen.getByText('Notifications')).toBeInTheDocument();
    expect(screen.queryByText('Master Data')).not.toBeInTheDocument();
    expect(screen.queryByText('User Management')).not.toBeInTheDocument();
    expect(screen.queryByText('Import Existing')).not.toBeInTheDocument();
  });

  it('redirects to /login when an API call returns 401 and refresh fails', async () => {
    localStorage.setItem('token', 'expired-token');
    localStorage.setItem('refreshToken', 'bad-refresh');

    server.use(
      http.get('/api/auth/me', () =>
        HttpResponse.json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Expired' } }, { status: 401 })
      ),
      http.post('/api/auth/refresh', () =>
        HttpResponse.json({ success: false, error: { code: 'INVALID_REFRESH_TOKEN', message: 'Invalid' } }, { status: 401 })
      ),
      http.get('/api/auth/bootstrap-status', () => HttpResponse.json({ needsBootstrap: false }))
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/Sign in to your account/i)).toBeInTheDocument();
    });
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('shows friendly message on 429 rate limit', async () => {
    server.use(
      http.get('/api/auth/bootstrap-status', () => HttpResponse.json({ needsBootstrap: false })),
      http.post('/api/auth/login', () =>
        HttpResponse.json(
          {
            success: false,
            error: {
              code: 'RATE_LIMIT_EXCEEDED',
              message: 'Too many authentication attempts. Please retry after 120 seconds.',
              details: { retryAfterSeconds: 120 },
            },
          },
          { status: 429, headers: { 'Retry-After': '120' } }
        )
      )
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/Sign in to your account/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'a@b.com' } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/120 seconds/i);
    });
  });
});
