const BASE_URL = '/api/constraints';

const getAuthHeaders = () => {
  const headers = {
    'Content-Type': 'application/json',
  };
  const token = localStorage.getItem('token');
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
};

const handleResponse = async (response) => {
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || `API Error: ${response.status} ${response.statusText}`);
  }
  return response.json();
};

export const constraintApi = {
  getConstraints: async () => {
    const response = await fetch(BASE_URL, {
      headers: getAuthHeaders(),
    });
    return handleResponse(response);
  },

  getConstraintRegistry: async () => {
    const response = await fetch(`${BASE_URL}/registry`, {
      headers: getAuthHeaders(),
    });
    return handleResponse(response);
  },

  getConstraintById: async (id) => {
    const response = await fetch(`${BASE_URL}/${id}`, {
      headers: getAuthHeaders(),
    });
    return handleResponse(response);
  },

  createConstraint: async (data) => {
    const response = await fetch(BASE_URL, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return handleResponse(response);
  },

  updateConstraint: async (id, data) => {
    const response = await fetch(`${BASE_URL}/${id}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return handleResponse(response);
  },

  deleteConstraint: async (id) => {
    const response = await fetch(`${BASE_URL}/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    return handleResponse(response);
  },

  toggleConstraintStatus: async (id, status) => {
    const response = await fetch(`${BASE_URL}/${id}/status`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ status }),
    });
    return handleResponse(response);
  },

  parseNaturalLanguageConstraint: async (naturalLanguage) => {
    const response = await fetch(`${BASE_URL}/ai/parse`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ naturalLanguage }),
    });
    return handleResponse(response);
  },

  analyzeConstraintConflicts: async () => {
    const response = await fetch(`${BASE_URL}/analyze-conflicts`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    return handleResponse(response);
  },
};
