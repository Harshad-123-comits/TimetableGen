import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../mocks/server';
import { AuthContext } from '../context/AuthContext';
import MasterDataHub from '../pages/MasterDataHub';

describe('Phase B: MasterDataHub Checklist & Completeness Status', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders progress bar, checklist items, and detected problems from GET /api/setup/status', async () => {
    server.use(
      http.get('/api/setup/status', () =>
        HttpResponse.json({
          overallProgress: 75,
          isReady: false,
          counts: {},
          items: [
            {
              key: 'collegeConfig',
              title: 'College Timings & Breaks',
              status: 'complete',
              counts: { workingDays: 5, teachingPeriods: 6, breaks: 1 },
              problems: [],
              link: '/college-config',
            },
            {
              key: 'subjects',
              title: 'Subjects & Teaching Sessions',
              status: 'incomplete',
              counts: { subjects: 2, sessions: 4 },
              problems: ['Subject CS501 has no eligible faculty.'],
              link: '/subjects',
            },
          ],
          problems: [
            {
              itemKey: 'subjects',
              severity: 'ERROR',
              message: 'Subject CS501 has no eligible faculty.',
              link: '/subjects',
            },
          ],
        })
      )
    );

    render(
      <AuthContext.Provider value={{ role: 'ADMIN', user: { name: 'Admin' }, isAuthenticated: true }}>
        <MemoryRouter>
          <MasterDataHub />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('75%')).toBeInTheDocument();
    });
    expect(screen.getByText('College Timings & Breaks')).toBeInTheDocument();
    expect(screen.getByText('Subjects & Teaching Sessions')).toBeInTheDocument();
    expect(screen.getAllByText(/Subject CS501 has no eligible faculty/i).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /Fix/i })).toHaveAttribute('href', '/subjects');
  });

  it('shows Read-Only badge for HOD on MasterDataHub', async () => {
    server.use(
      http.get('/api/setup/status', () =>
        HttpResponse.json({
          overallProgress: 100,
          isReady: true,
          counts: {},
          items: [],
          problems: [],
        })
      )
    );

    render(
      <AuthContext.Provider value={{ role: 'HOD', user: { name: 'HOD' }, isAuthenticated: true }}>
        <MemoryRouter>
          <MasterDataHub />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('Read-Only (HOD)')).toBeInTheDocument();
    });
  });
});
