import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import Scheduler from '../pages/Scheduler';
import { schedulerApi } from '../services/schedulerApi';

import { server } from '../mocks/server';
import { http, HttpResponse } from 'msw';

vi.mock('../services/schedulerApi', () => ({
  schedulerApi: {
    generateTimetable: vi.fn(),
    validateMove: vi.fn(),
    moveTimetable: vi.fn()
  }
}));

describe('Drag and Drop Frontend', () => {

  beforeEach(() => {
    vi.clearAllMocks();
    server.use(
      http.get('/api/config', () => HttpResponse.json({ workingDays: ["Monday", "Tuesday"], periods: [{ id: "P1", name: "Period 1", type: "TEACHING", startTime: "08:00", endTime: "09:00" }, { id: "P2", name: "Period 2", type: "TEACHING", startTime: "09:00", endTime: "10:00" }] })),
      http.get('/api/academic/semesters', () => HttpResponse.json([{ _id: "sem1", name: "Semester 1" }])),
      http.get('/api/academic/divisions', () => HttpResponse.json([{ _id: "div1", name: "Division A" }])),
      http.get('/api/subject', () => HttpResponse.json([{ _id: "sub1", name: "Subject 1" }])),
      http.get('/api/faculty', () => HttpResponse.json([{ _id: "fac1", name: "Faculty 1" }])),
      http.get('/api/resources', () => HttpResponse.json([{ _id: "res1", name: "Resource 1" }])),
      http.get('/api/academic/batches', () => HttpResponse.json([]))
    );
  });

  it('renders draggable session blocks and drop zones', async () => {
    schedulerApi.generateTimetable.mockResolvedValueOnce({
      status: 'OPTIMAL',
      version: 1,
      timetableId: 'tt1',
      timetable: [
        {
          sessionId: 's1',
          subjectId: 'sub1',
          facultyId: 'fac1',
          resourceId: 'res1',
          day: 'Monday',
          startPeriodId: 'P1',
          periodIds: ['P1']
        }
      ]
    });

    render(<MemoryRouter><Scheduler /></MemoryRouter>);
    
    // Check loading states
    await waitFor(() => { expect(screen.getByText('Semester 1')).toBeInTheDocument(); });
    
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'sem1' } });
    fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'div1' } });
    fireEvent.click(screen.getByText(/Generate Timetable/i));

    await waitFor(() => {
      expect(screen.getByText(/Timetable \(OPTIMAL\)/i)).toBeInTheDocument();
    });

    // We should have Subject 1 rendered which is our draggable block
    expect(screen.getByText(/Subject 1/i)).toBeInTheDocument();
  });
});
