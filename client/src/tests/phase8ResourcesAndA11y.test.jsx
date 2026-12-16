import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ResourceManager from '../pages/ResourceManager';
import { resourceApi, academicApi, equipmentApi } from '../services/entityApi';

vi.mock('../services/entityApi', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    resourceApi: {
      getResources: vi.fn(),
      getResourceTypes: vi.fn(),
      createResource: vi.fn(),
      updateResource: vi.fn(),
      deleteResource: vi.fn(),
    },
    academicApi: {
      ...actual.academicApi,
      getDepartments: vi.fn(),
    },
    equipmentApi: {
      getEquipment: vi.fn(),
    },
  };
});

describe('Phase 8: ResourceManager & ConfirmDialog UX', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resourceApi.getResourceTypes.mockResolvedValue([{ _id: 'rt1', name: 'Computer Lab' }]);
    academicApi.getDepartments.mockResolvedValue([{ _id: 'd1', name: 'Computer Science' }]);
    equipmentApi.getEquipment.mockResolvedValue([{ _id: 'eq1', name: 'Computers' }]);
  });

  it('loads resources, validates inline form errors, and uses ConfirmDialog on delete', async () => {
    resourceApi.getResources.mockResolvedValue([
      {
        _id: 'r1',
        name: 'Computer Lab 1',
        code: 'CS-LAB-1',
        resourceCategory: 'LAB',
        capacity: 60,
        workstations: 30,
        maxSimultaneousBatches: 2,
      },
    ]);
    resourceApi.deleteResource.mockResolvedValue({ message: 'deleted' });

    render(
      <MemoryRouter>
        <ResourceManager />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Computer Lab 1')).toBeInTheDocument();
    });

    // Open Add modal and submit empty form to verify inline validation
    fireEvent.click(screen.getByRole('button', { name: /\+ Add Resource/i }));
    fireEvent.click(screen.getByRole('button', { name: /Create Resource/i }));

    expect(screen.getByText('Resource name is required')).toBeInTheDocument();
    expect(screen.getByText('Resource code is required')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Close modal/i }));

    // Trigger Delete and verify custom ConfirmDialog renders
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByRole('dialog', { name: /Delete Resource/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));

    await waitFor(() => {
      expect(resourceApi.deleteResource).toHaveBeenCalledWith('r1');
    });
  });
});
