import { api } from './apiClient';

export const constraintApi = {
  getConstraints: () => api.get('/constraints'),
  getConstraintRegistry: () => api.get('/constraints/registry'),
  getConstraintById: (id) => api.get(`/constraints/${id}`),
  createConstraint: (data) => api.post('/constraints', data),
  updateConstraint: (id, data) => api.put(`/constraints/${id}`, data),
  deleteConstraint: (id) => api.delete(`/constraints/${id}`),
  toggleConstraintStatus: (id, status) => api.patch(`/constraints/${id}/status`, { status }),
  parseNaturalLanguageConstraint: (naturalLanguage) =>
    api.post('/constraints/ai/parse', { naturalLanguage }),
  analyzeConstraintConflicts: () => api.post('/constraints/analyze-conflicts', {}),
  previewConstraintImpact: (candidateConstraint) =>
    api.post('/constraints/preview-impact', { candidateConstraint }),
};
