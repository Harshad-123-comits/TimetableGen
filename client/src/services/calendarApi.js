import { api } from './apiClient';

export const calendarApi = {
  list: (filters = {}) => {
    const params = new URLSearchParams();
    if (filters.academicYearId) params.set('academicYearId', filters.academicYearId);
    if (filters.semesterId) params.set('semesterId', filters.semesterId);
    if (filters.departmentId) params.set('departmentId', filters.departmentId);
    const qs = params.toString();
    return api.get(qs ? `/calendar?${qs}` : '/calendar');
  },
  getById: (id) => api.get(`/calendar/${id}`),
  create: (data) => api.post('/calendar', data),
  update: (id, data) => api.put(`/calendar/${id}`, data),
  remove: (id) => api.delete(`/calendar/${id}`),
  parseHolidaysCsv: (csvText) => api.post('/calendar/parse-holidays-csv', { csvText }),
};
