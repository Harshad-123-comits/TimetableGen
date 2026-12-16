import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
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

  it('can open create form', async () => {
    render(<ConstraintManager />);
    await waitFor(() => screen.getByText('+ Add Manual Constraint'));
    fireEvent.click(screen.getByText('+ Add Manual Constraint'));
    
    await waitFor(() => {
      expect(screen.getByText('Create Manual Constraint')).toBeInTheDocument();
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
