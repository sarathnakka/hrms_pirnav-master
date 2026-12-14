import { apiClient } from '../../services/apiClient';

export const ADMIN_EMPLOYEE_ENDPOINTS = Object.freeze({
  list: '/api/Employees',
  details: (employeeId) =>
    `/api/EmployeeFullDetail/${encodeURIComponent(String(employeeId || '').trim())}`,
});

export function getAdminEmployees(token, options = {}) {
  return apiClient.get(ADMIN_EMPLOYEE_ENDPOINTS.list, { ...options, token });
}

export function getAdminEmployeeDetails(token, employeeId, options = {}) {
  return apiClient.get(ADMIN_EMPLOYEE_ENDPOINTS.details(employeeId), { ...options, token });
}
