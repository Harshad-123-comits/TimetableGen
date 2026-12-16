import React from 'react';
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
    generateTimetable: vi.fn()
  }
}));

const originalError = console.error;

describe('Scheduler Frontend Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    console.error = originalError;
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

  it('should render context selection and fetch baseline data', async () => {
    render(<MemoryRouter><Scheduler /></MemoryRouter>);
    
    // Check loading states
    expect(screen.getByText(/Generate Timetable/i)).toBeInTheDocument();
    
    // Wait for fetch
    await waitFor(() => {
      expect(screen.getByText('Semester 1')).toBeInTheDocument();
    });
    expect(screen.getByText('Division A')).toBeInTheDocument();
  });

  it('should show error if context is missing on generate', async () => {
    render(<MemoryRouter><Scheduler /></MemoryRouter>);
    await waitFor(() => { expect(screen.getByText('Semester 1')).toBeInTheDocument(); });
    
    window.alert = vi.fn();
    fireEvent.click(screen.getByText(/Generate Timetable/i));
    
    expect(window.alert).toHaveBeenCalledWith("Please select Semester and Division");
  });

  it('should trigger generation and show loading state', async () => {
    schedulerApi.generateTimetable.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve({ status: 'OPTIMAL', timetable: [] }), 100)));
    
    render(<MemoryRouter><Scheduler /></MemoryRouter>);
    await waitFor(() => { expect(screen.getByText('Semester 1')).toBeInTheDocument(); });
    
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'sem1' } });
    fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'div1' } });
    
    fireEvent.click(screen.getByText(/Generate Timetable/i));
    
    expect(screen.getByText(/Generating.../i)).toBeInTheDocument();
    
    await waitFor(() => {
      expect(screen.getByText(/Timetable \(OPTIMAL\)/i)).toBeInTheDocument();
    });
  });

  it('should render OPTIMAL timetable grid and handle multi-period correctly', async () => {
    schedulerApi.generateTimetable.mockResolvedValueOnce({
      status: 'OPTIMAL',
      qualityScore: 100,
      statistics: { wallTime: 1.5 },
      timetable: [
        {
          sessionId: 's1',
          subjectId: 'sub1', // Will fall back to Subject 1
          facultyId: 'f1',
          resourceId: 'r1',
          divisionId: 'div1',
          day: 'Monday',
          startPeriodId: 'P1',
          periodIds: ['P1', 'P2'] // Multi-period
        }
      ]
    });

    render(<MemoryRouter><Scheduler /></MemoryRouter>);
    await waitFor(() => { expect(screen.getByText('Semester 1')).toBeInTheDocument(); });
    
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'sem1' } });
    fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'div1' } });
    fireEvent.click(screen.getByText(/Generate Timetable/i));

    await waitFor(() => {
      expect(screen.getByText(/Timetable \(OPTIMAL\)/i)).toBeInTheDocument();
    });

    // Check dynamic grid days
    expect(screen.getByText('Monday')).toBeInTheDocument();
    expect(screen.getByText('Tuesday')).toBeInTheDocument();
    
    // Check entry rendered (Subject name will be "Subject 1" due to mock fetch)
    const entry = screen.getByText(/Subject 1/i);
    expect(entry).toBeInTheDocument();
    
    // The td should have colSpan 2 because it's P1 & P2
    const td = entry.closest('td');
    expect(td).toHaveAttribute('colSpan', '2');
  });

  it('should render INFEASIBLE diagnostics correctly', async () => {
    schedulerApi.generateTimetable.mockResolvedValueOnce({
      status: 'INFEASIBLE',
      diagnostics: [
        { code: 'NO_COMPATIBLE_RESOURCE', message: 'No lab available' }
      ]
    });

    render(<MemoryRouter><Scheduler /></MemoryRouter>);
    await waitFor(() => { expect(screen.getByText('Semester 1')).toBeInTheDocument(); });
    
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'sem1' } });
    fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'div1' } });
    fireEvent.click(screen.getByText(/Generate Timetable/i));

    await waitFor(() => {
      expect(screen.getByText(/Timetable cannot be generated \(INFEASIBLE\)/i)).toBeInTheDocument();
      expect(screen.getByText(/No lab available/i)).toBeInTheDocument();
      expect(screen.getByText(/NO_COMPATIBLE_RESOURCE/i)).toBeInTheDocument();
    });
  });

  it('should render ERROR state on API failure', async () => {
    schedulerApi.generateTimetable.mockRejectedValueOnce({
      message: 'Server crashed'
    });

    render(<MemoryRouter><Scheduler /></MemoryRouter>);
    await waitFor(() => { expect(screen.getByText('Semester 1')).toBeInTheDocument(); });
    
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'sem1' } });
    fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'div1' } });
    fireEvent.click(screen.getByText(/Generate Timetable/i));

    await waitFor(() => {
      expect(screen.getByText(/Server crashed/i)).toBeInTheDocument();
    });
  });
});
