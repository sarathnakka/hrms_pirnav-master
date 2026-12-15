import { apiClient } from '../../services/apiClient';

export const ADMIN_ATTENDANCE_ENDPOINTS = Object.freeze({ daily: '/api/Attendance/today' });

export function getAdminAttendance(token, { date, status = 'All', search = '', ...options } = {}) {
  const query = new URLSearchParams({ date, status, search }).toString();
  return apiClient.get(`${ADMIN_ATTENDANCE_ENDPOINTS.daily}?${query}`, { ...options, token });
}
