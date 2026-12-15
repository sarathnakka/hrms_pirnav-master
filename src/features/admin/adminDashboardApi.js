import { apiClient } from '../../services/apiClient';

export const ADMIN_DASHBOARD_ENDPOINTS = Object.freeze({
  overview: '/api/dashboard',
  attendance: '/api/Attendance/admin-dashboard-overview',
  birthdays: '/api/Employees/upcoming-birthdays',
});

export function getAdminDashboardOverview(token, options = {}) {
  return apiClient.get(ADMIN_DASHBOARD_ENDPOINTS.overview, { ...options, token });
}

export function getAdminAttendanceOverview(token, options = {}) {
  return apiClient.get(ADMIN_DASHBOARD_ENDPOINTS.attendance, { ...options, token });
}

export function getAdminUpcomingBirthdays(token, options = {}) {
  return apiClient.get(ADMIN_DASHBOARD_ENDPOINTS.birthdays, { ...options, token });
}
