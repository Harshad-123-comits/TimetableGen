import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../mocks/server';
import { AuthContext } from '../context/AuthContext';
import ExamWizard from '../pages/ExamWizard';

describe('Phase H: ExamWizard E2E UI Flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('walks through Context -> Exam Setup -> AI Rules Preview -> Pre-check -> Generate -> Review Lock, Lifecycle & Exports', async () => {
    let locked = false;
    let status = 'DRAFT';

    server.use(
      http.get('/api/wizard-sessions', () => HttpResponse.json(null)),
      http.get('/api/wizard-sessions/:type', () => HttpResponse.json(null)),
      http.put('/api/wizard-sessions/EXAM', async ({ request }) => {
        const body = await request.json();
        return HttpResponse.json({ _id: 'ws-exam-1', type: 'EXAM', ...body });
      }),
      http.get('/api/academic/years', () => HttpResponse.json([{ _id: 'yr1', name: '2026-27' }])),
      http.get('/api/academic/semesters', () =>
        HttpResponse.json([{ _id: 'sem1', name: 'Sem 5', academicYearId: 'yr1' }])
      ),
      http.get('/api/academic/departments', () =>
        HttpResponse.json([{ _id: 'dept1', name: 'Computer Science', code: 'CSE' }])
      ),
      http.get('/api/academic/divisions', () => HttpResponse.json([])),
      http.get('/api/exam/setup-summary', () =>
        HttpResponse.json({
          subjects: [
            { _id: 'sub1', name: 'Algorithms', code: 'CS301', year: '3rd Year', eligibleFacultyIds: ['fac1'] },
          ],
          rooms: [{ _id: 'r1', name: 'Hall A', seatingCapacity: 60 }],
          faculty: [{ _id: 'fac1', name: 'Dr. Sharma' }],
          config: null,
          sessions: [],
        })
      ),
      http.post('/api/exam/configs', async ({ request }) => {
        const body = await request.json();
        return HttpResponse.json({
          config: { _id: 'cfg1', ...body, rules: body.rules || [] },
          sessions: [{ _id: 'es1' }],
        }, { status: 201 });
      }),
      http.get('/api/exam/configs/cfg1', () =>
        HttpResponse.json({
          _id: 'cfg1',
          academicYearId: 'yr1',
          semesterId: 'sem1',
          departmentId: 'dept1',
          years: ['3rd Year'],
          startDate: '2026-05-01',
          endDate: '2026-05-15',
          slots: [{ id: 'MORN', name: 'Morning', startTime: '09:30', endTime: '12:30' }],
          roomIds: ['r1'],
          invigilatorPoolIds: ['fac1'],
          rules: [],
        })
      ),
      http.post('/api/exam/rules/ai-parse', () =>
        HttpResponse.json({
          status: 'PROPOSAL',
          rule: {
            code: 'MIN_GAP_DAYS',
            type: 'HARD',
            weight: 8,
            params: { days: 1 },
            humanSummary: 'Ensure at least 1 gap day(s) between exams of the same year/group.',
            supportedBySolver: true,
          },
        })
      ),
      http.post('/api/exam/precheck', () =>
        HttpResponse.json({
          canGenerate: true,
          errors: [],
          warnings: [],
          summary: { examCount: 1, examDateCount: 10, totalSeatingCapacity: 60 },
        })
      ),
      http.post('/api/exam/jobs', () => HttpResponse.json({ jobId: 'job-exam-1', status: 'PENDING', progress: 0 }, { status: 202 })),
      http.get('/api/scheduler/jobs/job-exam-1', () =>
        HttpResponse.json({ jobId: 'job-exam-1', status: 'COMPLETED', progress: 100, result: { timetableId: 'exam-tt-1' } })
      ),
      http.get('/api/exam/timetables/exam-tt-1', () =>
        HttpResponse.json({
          _id: 'exam-tt-1',
          version: 1,
          status,
          entries: [
            {
              examSessionId: 'es1',
              subjectCode: 'CS301',
              subjectName: 'Algorithms',
              year: '3rd Year',
              date: '2026-05-02',
              slotId: 'MORN',
              slotName: 'Morning',
              startTime: '09:30',
              endTime: '12:30',
              roomAllocations: [{ resourceId: 'r1', roomName: 'Hall A', allocatedStudents: 60, invigilatorIds: [{ _id: 'fac1', name: 'Dr. Sharma' }] }],
              locked,
            },
          ],
        })
      ),
      http.patch('/api/exam/timetables/exam-tt-1/lock', () => {
        locked = !locked;
        return HttpResponse.json({
          _id: 'exam-tt-1',
          version: 1,
          status,
          entries: [
            {
              examSessionId: 'es1',
              subjectCode: 'CS301',
              subjectName: 'Algorithms',
              year: '3rd Year',
              date: '2026-05-02',
              slotId: 'MORN',
              slotName: 'Morning',
              startTime: '09:30',
              endTime: '12:30',
              roomAllocations: [{ resourceId: 'r1', roomName: 'Hall A', allocatedStudents: 60, invigilatorIds: [{ _id: 'fac1', name: 'Dr. Sharma' }] }],
              locked,
            },
          ],
        });
      }),
      http.post('/api/exam/timetables/exam-tt-1/request-approval', () => {
        status = 'APPROVAL_REQUESTED';
        return HttpResponse.json({
          _id: 'exam-tt-1',
          version: 2,
          status,
          entries: [
            {
              examSessionId: 'es1',
              subjectCode: 'CS301',
              subjectName: 'Algorithms',
              year: '3rd Year',
              date: '2026-05-02',
              slotId: 'MORN',
              slotName: 'Morning',
              startTime: '09:30',
              endTime: '12:30',
              roomAllocations: [{ resourceId: 'r1', roomName: 'Hall A', allocatedStudents: 60, invigilatorIds: [{ _id: 'fac1', name: 'Dr. Sharma' }] }],
              locked,
            },
          ],
        });
      })
    );

    render(
      <AuthContext.Provider value={{ role: 'ADMIN', user: { name: 'Admin' }, isAuthenticated: true }}>
        <MemoryRouter initialEntries={['/timetables/exam/new']}>
          <Routes>
            <Route path="/timetables/exam/new" element={<ExamWizard />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    );

    // Step 1: Context (multi-year)
    await waitFor(() => {
      expect(screen.getByLabelText(/Academic Year/i)).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/Academic Year/i), { target: { value: 'yr1' } });
    fireEvent.change(screen.getByLabelText(/Semester/i), { target: { value: 'sem1' } });
    fireEvent.change(screen.getByLabelText(/Department/i), { target: { value: 'dept1' } });
    fireEvent.click(screen.getByText('3rd Year'));
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));

    // Step 2: Exam Setup
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Save Exam Setup & Continue/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Exam Setup & Continue/i }));

    // Step 3: Rules via AI
    await waitFor(() => {
      expect(screen.getByText(/AI Exam Rules/i)).toBeInTheDocument();
    });
    fireEvent.change(screen.getByPlaceholderText(/At least 1 gap day/i), {
      target: { value: 'At least 1 gap day between exams' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Preview Rule/i }));
    await waitFor(() => {
      expect(screen.getByText('MIN_GAP_DAYS')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Add Rule/i }));
    await waitFor(() => {
      expect(screen.getByText(/Active Exam Rules \(1\)/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));

    // Step 4: Pre-check
    await waitFor(() => {
      expect(screen.getByText(/Exam Pre-check Passed/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));

    // Step 5: Generate
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Start Exam Generation/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Start Exam Generation/i }));

    // Step 6: Review & Publish
    await waitFor(() => {
      expect(screen.getByText(/Exam Schedule Review/i)).toBeInTheDocument();
      expect(screen.getByText(/Algorithms/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Duty Chart/i }));
    expect(screen.getByText(/INVIGILATOR View/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Lock CS301/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Unlock CS301/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Request Approval/i }));
    await waitFor(() => {
      expect(screen.getByText(/APPROVAL_REQUESTED/i)).toBeInTheDocument();
    });
  });
});
