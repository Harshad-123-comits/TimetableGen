import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../mocks/server';
import { AuthContext } from '../context/AuthContext';
import AcademicCalendar from '../pages/AcademicCalendar';

describe('Phase 1 (Hours Planner): AcademicCalendar UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders month calendar grid, weekday teaching counts, effective weeks, and inline date validation', async () => {
    server.use(
      http.get('/api/academic/years', () => HttpResponse.json([{ _id: 'y1', name: '2026-27' }])),
      http.get('/api/academic/semesters', () => HttpResponse.json([{ _id: 's1', name: 'Sem 1', academicYearId: 'y1' }])),
      http.get('/api/academic/departments', () => HttpResponse.json([{ _id: 'd1', name: 'CSE', code: 'CSE' }])),
      http.get('/api/calendar', () =>
        HttpResponse.json([
          {
            _id: 'cal1',
            name: 'Odd Sem 2026',
            academicYearId: { _id: 'y1', name: '2026-27' },
            semesterId: { _id: 's1', name: 'Sem 1' },
            startDate: '2026-08-03',
            endDate: '2026-08-28',
            workingWeekdays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
            holidays: [{ date: '2026-08-17', name: 'Founder Day' }],
            vacations: [{ from: '2026-08-24', to: '2026-08-26', name: 'Mid Break' }],
            noTeachingRanges: [],
            dayOverrides: [{ date: '2026-08-22', followsWeekday: 'Monday' }],
            calendarVersion: 1,
            summary: {
              totalTeachingDays: 17,
              effectiveWeeks: 3.4,
              totalAvailableTeachingHours: 68,
              teachingDaysPerWeekday: { Monday: 4, Tuesday: 3, Wednesday: 3, Thursday: 4, Friday: 3, Saturday: 0 },
              teachingDates: [
                { date: '2026-08-03', effectiveWeekday: 'Monday', overridden: false },
                { date: '2026-08-22', effectiveWeekday: 'Monday', overridden: true },
              ],
            },
          },
        ])
      )
    );

    render(
      <AuthContext.Provider value={{ role: 'ADMIN', user: { name: 'Admin' }, isAuthenticated: true }}>
        <MemoryRouter>
          <AcademicCalendar />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Odd Sem 2026/)).toBeInTheDocument();
    });

    expect(screen.getByText('3.4')).toBeInTheDocument();
    expect(screen.getByText(/68/)).toBeInTheDocument();
    expect(screen.getAllByText(/Founder Day/i).length).toBeGreaterThan(0);

    // Trigger inline validation when endDate < startDate
    fireEvent.click(screen.getByRole('button', { name: /\+ New Calendar/i }));
    fireEvent.change(screen.getByLabelText(/Start Date/i), { target: { value: '2026-09-10' } });
    fireEvent.change(screen.getByLabelText(/End Date/i), { target: { value: '2026-09-01' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Calendar/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/end date/i);
    });
  });
});
