import { api } from './apiClient';

const triggerDownload = (blob, filename) => {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.URL.revokeObjectURL(url);
};

export const examApi = {
  getSetupSummary: ({ academicYearId, semesterId, departmentId, years = [] }) => {
    const params = new URLSearchParams();
    if (academicYearId) params.set('academicYearId', academicYearId);
    if (semesterId) params.set('semesterId', semesterId);
    if (departmentId) params.set('departmentId', departmentId);
    if (years.length > 0) params.set('years', years.join(','));
    return api.get(`/exam/setup-summary?${params.toString()}`);
  },
  saveConfig: (payload) => api.post('/exam/configs', payload),
  getConfig: (id) => api.get(`/exam/configs/${id}`),
  parseRule: (prompt) => api.post('/exam/rules/ai-parse', { prompt }),
  precheck: (configId) => api.post('/exam/precheck', { configId }),
  startJob: (payload) => api.post('/exam/jobs', payload),
  getTimetables: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return api.get(qs ? `/exam/timetables?${qs}` : '/exam/timetables');
  },
  getTimetable: (id) => api.get(`/exam/timetables/${id}`),
  toggleLock: (id, examSessionId, locked) =>
    api.patch(`/exam/timetables/${id}/lock`, { examSessionId, locked }),
  moveEntry: (id, payload) => api.put(`/exam/timetables/${id}/move`, payload),
  requestApproval: (id, expectedVersion) =>
    api.post(`/exam/timetables/${id}/request-approval`, { expectedVersion }),
  approveTimetable: (id, expectedVersion) =>
    api.post(`/exam/timetables/${id}/approve`, { expectedVersion }),
  rejectTimetable: (id, reason, expectedVersion) =>
    api.post(`/exam/timetables/${id}/reject`, { reason, expectedVersion }),
  publishTimetable: (id, expectedVersion) =>
    api.post(`/exam/timetables/${id}/publish`, { expectedVersion }),
  downloadCsv: async (id, view = 'date') => {
    const blob = await api.blob(`/exam/timetables/${id}/export/csv?view=${view}`);
    triggerDownload(blob, `exam-${id}-${view}.csv`);
  },
  downloadPdf: async (id, view = 'date') => {
    const blob = await api.blob(`/exam/timetables/${id}/export/pdf?view=${view}`);
    triggerDownload(blob, `exam-${id}-${view}.pdf`);
  },
};
