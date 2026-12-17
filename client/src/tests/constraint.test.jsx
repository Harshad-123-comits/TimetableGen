import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { http, HttpResponse } from 'msw';
import { server } from '../mocks/server';
import ConstraintManager from '../pages/ConstraintManager';
import AIConstraintAssistant from '../pages/AIConstraintAssistant';

describe('ConstraintManager', () => {
  it('loads and displays constraints', async () => {
    render(<ConstraintManager />);
    expect(screen.getByText(/Loading constraints.../i)).toBeInTheDocument();
    
    await waitFor(() => {
      expect(screen.getByText('MAX_CONSECUTIVE_LECTURES')).toBeInTheDocument();
    });
  });

  it('can open create form and save global COLLEGE constraint without Target ID', async () => {
    let submittedPayload = null;
    server.use(
      http.get('/api/constraints/registry', () =>
        HttpResponse.json({
          MAX_CONSECUTIVE_LECTURES: {
            code: 'MAX_CONSECUTIVE_LECTURES',
            name: 'Maximum Consecutive Lectures',
            allowedScopes: ['FACULTY', 'DEPARTMENT', 'DIVISION', 'COLLEGE'],
            allowedTypes: ['HARD', 'SOFT'],
            parameters: { maximum: { type: 'integer', required: true, minimum: 1 } },
          },
        })
      ),
      http.post('/api/constraints', async ({ request }) => {
        submittedPayload = await request.json();
        return HttpResponse.json({ _id: 'c-global', ...submittedPayload }, { status: 201 });
      })
    );

    render(<ConstraintManager />);
    await waitFor(() => screen.getByText('+ Add Manual Constraint'));
    fireEvent.click(screen.getByText('+ Add Manual Constraint'));
    
    await waitFor(() => {
      expect(screen.getByText('Create Manual Constraint')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/^Scope$/i), { target: { value: 'COLLEGE' } });
    expect(screen.getByText(/Global across entire college/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/maximum/i), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Constraint/i }));

    await waitFor(() => {
      expect(submittedPayload).not.toBeNull();
      expect(submittedPayload.scope).toBe('COLLEGE');
      expect(submittedPayload.name).toBe('Maximum Consecutive Lectures');
      expect(submittedPayload.target).toEqual({});
      expect(submittedPayload.parameters.maximum).toBe(2);
    });
  });
});

describe('AIConstraintAssistant', () => {
  it('submits valid natural language and shows proposal', async () => {
    render(<AIConstraintAssistant />);
    const input = screen.getByPlaceholderText(/e.g. Professor Patil/i);
    const button = screen.getByText('Analyze Rule');

    fireEvent.change(input, { target: { value: 'max 2 lectures' } });
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByText('Detected Constraint')).toBeInTheDocument();
      expect(screen.getByText('MAX_CONSECUTIVE_LECTURES')).toBeInTheDocument();
    });
  });

  it('handles needs clarification state', async () => {
    render(<AIConstraintAssistant />);
    const input = screen.getByPlaceholderText(/e.g. Professor Patil/i);
    const button = screen.getByText('Analyze Rule');

    fireEvent.change(input, { target: { value: 'give them a break' } });
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByText('More information is required:')).toBeInTheDocument();
      expect(screen.getByText('Which faculty member?')).toBeInTheDocument();
    });
  });

  it('handles entity ambiguous state', async () => {
    render(<AIConstraintAssistant />);
    const input = screen.getByPlaceholderText(/e.g. Professor Patil/i);
    const button = screen.getByText('Analyze Rule');

    fireEvent.change(input, { target: { value: 'Patil' } });
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByText('Multiple entities match your request:')).toBeInTheDocument();
      expect(screen.getByText('Rajesh Patil')).toBeInTheDocument();
      expect(screen.getByText('Suresh Patil')).toBeInTheDocument();
    });
  });

  it('handles network error', async () => {
    render(<AIConstraintAssistant />);
    const input = screen.getByPlaceholderText(/e.g. Professor Patil/i);
    const button = screen.getByText('Analyze Rule');

    fireEvent.change(input, { target: { value: 'error' } });
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByText('Unable to process constraint')).toBeInTheDocument();
    });
  });
});
