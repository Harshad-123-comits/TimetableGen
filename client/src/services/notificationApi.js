import { api } from './apiClient';

export const notificationApi = {
  list: (limit = 30) => api.get(`/notifications?limit=${limit}`),
  markRead: (id) => api.patch(`/notifications/${id}/read`, {}),
  markAllRead: () => api.patch('/notifications/read-all', {}),
};
