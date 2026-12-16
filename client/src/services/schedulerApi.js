import { api } from './apiClient';

const triggerDownload = (blob, filename) => {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.URL.revokeObjectURL(url);
};

export const schedulerApi = {
  generateTimetable: (academicContext, options = {}) =>
    api.post('/scheduler/generate', academicContext, { timeoutMs: 130000, ...options }),

  getTimetables: (params = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== '')
    ).toString();
    return api.get(qs ? `/scheduler/timetables?${qs}` : '/scheduler/timetables');
  },

  getTimetableById: (id) => api.get(`/scheduler/timetables/${id}`),

  validateMove: (data, options = {}) => api.post('/scheduler/validate-move', data, options),

  moveTimetable: (id, data) => api.put(`/scheduler/timetables/${id}/move`, data),

  createDraft: (id) => api.post(`/scheduler/timetables/${id}/create-draft`, {}),

  requestApproval: (id, expectedVersion) =>
    api.post(`/scheduler/timetables/${id}/request-approval`, { expectedVersion }),

  approveTimetable: (id, expectedVersion) =>
    api.post(`/scheduler/timetables/${id}/approve`, { expectedVersion }),

  rejectTimetable: (id, reason, expectedVersion) =>
    api.post(`/scheduler/timetables/${id}/reject`, { reason, expectedVersion }),

  publishTimetable: (id, expectedVersion) =>
    api.post(`/scheduler/timetables/${id}/publish`, { expectedVersion }),

  getAuditLogs: (id) => api.get(`/scheduler/timetables/${id}/audit`),

  downloadTimetableCsv: async (id, query = '') => {
    const suffix = query ? `?${query}` : '';
    const blob = await api.blob(`/export/timetable/${id}/csv${suffix}`);
    triggerDownload(blob, `timetable-${id}.csv`);
  },

  downloadTimetablePdf: async (id, query = '') => {
    const suffix = query ? `?${query}` : '';
    const blob = await api.blob(`/export/timetable/${id}/pdf${suffix}`);
    triggerDownload(blob, `timetable-${id}.pdf`);
  },

  getTimetableAnalytics: (id) => api.get(`/reports/timetable/${id}/analytics`),
};
