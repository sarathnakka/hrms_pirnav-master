import { apiClient } from '../../services/apiClient';

export const ADMIN_LEAVE_ENDPOINTS = Object.freeze({
  leaves: '/api/EmployeeLeave/all',
  wfh: '/api/EmployeeLeave/all-wfh',
  leaveStatus: (id) => `/api/EmployeeLeave/approve-reject/${encodeURIComponent(id)}`,
  wfhStatus: (id) => `/api/EmployeeLeave/update-wfh-status/${encodeURIComponent(id)}`,
});

export const getAdminLeaveRequests = (token, options = {}) =>
  apiClient.get(ADMIN_LEAVE_ENDPOINTS.leaves, { ...options, token });
export const getAdminWfhRequests = (token, options = {}) =>
  apiClient.get(ADMIN_LEAVE_ENDPOINTS.wfh, { ...options, token });

function statusUrl(endpoint, status, approvalRemark) {
  const params = new URLSearchParams({ status });
  if (String(approvalRemark || '').trim()) params.set('approvalRemark', approvalRemark.trim());
  return `${endpoint}?${params.toString()}`;
}

export const updateAdminLeaveStatus = (token, id, status, approvalRemark, options = {}) =>
  apiClient.put(statusUrl(ADMIN_LEAVE_ENDPOINTS.leaveStatus(id), status, approvalRemark), null, {
    ...options, token,
  });
export const updateAdminWfhStatus = (token, id, status, approvalRemark, options = {}) =>
  apiClient.put(statusUrl(ADMIN_LEAVE_ENDPOINTS.wfhStatus(id), status, approvalRemark), null, {
    ...options, token,
  });
