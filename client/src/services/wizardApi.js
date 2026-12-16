import { api } from './apiClient';

export const wizardApi = {
  listSessions: () => api.get('/wizard-sessions'),
  getSession: (type, ctxId) => {
    if (ctxId && /^[0-9a-fA-F]{24}$/.test(ctxId)) {
      return api.get(`/wizard-sessions/${ctxId}`);
    }
    return api.get(`/wizard-sessions?type=${encodeURIComponent(type)}`);
  },
  saveSession: (type, payload) => api.put(`/wizard-sessions/${type}`, payload),
  deleteSession: (type) => api.delete(`/wizard-sessions/${type}`),
};
