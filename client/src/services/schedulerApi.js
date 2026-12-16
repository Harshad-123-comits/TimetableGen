const BASE_URL = '/api/scheduler';

const getAuthHeaders = () => {
  const headers = { 'Content-Type': 'application/json' };
  const token = localStorage.getItem('token');
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
};

export const schedulerApi = {
  generateTimetable: async (academicContext) => {
    const response = await fetch(`${BASE_URL}/generate`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(academicContext),
    });
    if (!response.ok) throw await response.json();
    return response.json();
  },

  getTimetables: async () => {
    const response = await fetch(`${BASE_URL}/timetables`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) throw await response.json();
    return response.json();
  },

  getTimetableById: async (id) => {
    const response = await fetch(`${BASE_URL}/timetables/${id}`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) throw await response.json();
    return response.json();
  },

  validateMove: async (data) => {
    const response = await fetch(`${BASE_URL}/validate-move`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    if (!response.ok) throw await response.json();
    return response.json();
  },

  moveTimetable: async (id, data) => {
    const response = await fetch(`${BASE_URL}/timetables/${id}/move`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    if (!response.ok) throw await response.json();
    return response.json();
  },

  createDraft: async (id) => {
    const response = await fetch(`${BASE_URL}/timetables/${id}/create-draft`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    if (!response.ok) throw await response.json();
    return response.json();
  },

  requestApproval: async (id) => {
    const response = await fetch(`${BASE_URL}/timetables/${id}/request-approval`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    if (!response.ok) throw await response.json();
    return response.json();
  },

  approveTimetable: async (id) => {
    const response = await fetch(`${BASE_URL}/timetables/${id}/approve`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    if (!response.ok) throw await response.json();
    return response.json();
  },

  rejectTimetable: async (id, reason) => {
    const response = await fetch(`${BASE_URL}/timetables/${id}/reject`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ reason }),
    });
    if (!response.ok) throw await response.json();
    return response.json();
  },

  publishTimetable: async (id) => {
    const response = await fetch(`${BASE_URL}/timetables/${id}/publish`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    if (!response.ok) throw await response.json();
    return response.json();
  },

  getAuditLogs: async (id) => {
    const response = await fetch(`${BASE_URL}/timetables/${id}/audit`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) throw await response.json();
    return response.json();
  },

  downloadTimetableCsv: async (id) => {
    const response = await fetch(`/api/export/timetable/${id}/csv`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) throw await response.json();
    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `timetable-${id}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);
  },

  downloadTimetablePdf: async (id) => {
    const response = await fetch(`/api/export/timetable/${id}/pdf`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) throw await response.json();
    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `timetable-${id}.pdf`;
    a.click();
    window.URL.revokeObjectURL(url);
  },

  getTimetableAnalytics: async (id) => {
    const response = await fetch(`/api/reports/timetable/${id}/analytics`, {
      headers: getAuthHeaders(),
    });
    if (!response.ok) throw await response.json();
    return response.json();
  }
};
