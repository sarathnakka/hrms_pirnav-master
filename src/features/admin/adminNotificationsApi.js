import { apiClient } from '../../services/apiClient';

export const ADMIN_NOTIFICATION_ENDPOINTS = Object.freeze({
  list: '/api/admin-notifications',
  read: (id) => `/api/admin-notifications/read/${encodeURIComponent(id)}`,
  readAll: '/api/admin-notifications/read-all',
});

export const getAdminNotifications = (token, options = {}) =>
  apiClient.get(ADMIN_NOTIFICATION_ENDPOINTS.list, { ...options, token });
export const markAdminNotificationRead = (token, id, options = {}) =>
  apiClient.put(ADMIN_NOTIFICATION_ENDPOINTS.read(id), null, { ...options, token });
export const markAllAdminNotificationsRead = (token, options = {}) =>
  apiClient.put(ADMIN_NOTIFICATION_ENDPOINTS.readAll, null, { ...options, token });
