import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../mocks/server';
import { AuthContext } from '../context/AuthContext';
import ImpactReport from '../pages/ImpactReport';

describe('Phase F: ImpactReport UI & Admin Apply Flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('allows ADMIN to apply an impact report and create Draft v+1 versions', async () => {
    let reportState = {
      _id: 'imp1',
      status: 'READY_TO_APPLY',
      reason: 'Requires moving 1 session across 1 timetable.',
      affectedTimetables: [
        {
          timetableId: 'tt-ece-1',
          departmentId: 'dept-ece',
          departmentName: 'ECE',
          sourceVersion: 1,
          movedSessions: [
            { sessionId: 's1', subjectName: 'Signals (EC301)', before: 'Monday P1', after: 'Tuesday P1', reason: 'Faculty clash' },
          ],
        },
      ],
    };

    server.use(
      http.get('/api/scheduler/impact', () => HttpResponse.json([reportState])),
      http.post('/api/scheduler/impact/imp1/apply', () => {
        reportState = {
          ...reportState,
          status: 'APPLIED',
          affectedTimetables: [{ ...reportState.affectedTimetables[0], createdDraftTimetableId: 'tt-ece-v2' }],
        };
        return HttpResponse.json({ report: reportState, createdDrafts: [{ _id: 'tt-ece-v2' }] });
      })
    );

    render(
      <AuthContext.Provider value={{ role: 'ADMIN', user: { name: 'Admin' }, isAuthenticated: true }}>
        <MemoryRouter>
          <ImpactReport />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('Signals (EC301)')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Apply & Create Draft v\+1 Versions/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Apply & Create Draft v\+1 Versions/i }));
    await waitFor(() => {
      expect(screen.getByText('APPLIED')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /Open Draft v\+1/i })).toHaveAttribute('href', '/scheduler?id=tt-ece-v2');
    });
  });
});
