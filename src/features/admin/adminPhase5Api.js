import { apiClient } from '../../services/apiClient';

export const ADMIN_PHASE5_ENDPOINTS = Object.freeze({
  payroll: '/api/PaySlip/recent',
  faceSummary: '/api/FaceRecognition/summary',
  faceRegistrations: '/api/FaceRecognition/registrations',
  faceRegistration: (employeeId) => `/api/FaceRecognition/registrations/${encodeURIComponent(employeeId)}`,
  auditLogs: '/api/AuditLogs',
  auditSummary: '/api/AuditLogs/summary',
  auditLog: (id) => `/api/AuditLogs/${encodeURIComponent(id)}`,
});

export const getAdminPayroll = (token, options = {}) =>
  apiClient.get(ADMIN_PHASE5_ENDPOINTS.payroll, { ...options, token });

export const getFaceIdentitySummary = (token, options = {}) =>
  apiClient.get(ADMIN_PHASE5_ENDPOINTS.faceSummary, { ...options, token });

export const getFaceIdentityRegistrations = (token, params, options = {}) =>
  apiClient.get(`${ADMIN_PHASE5_ENDPOINTS.faceRegistrations}?${new URLSearchParams(params).toString()}`, { ...options, token });

export const getFaceIdentityRegistration = (token, employeeId, options = {}) =>
  apiClient.get(ADMIN_PHASE5_ENDPOINTS.faceRegistration(employeeId), { ...options, token });

export const getAuditLogs = (token, params, options = {}) =>
  apiClient.get(`${ADMIN_PHASE5_ENDPOINTS.auditLogs}?${new URLSearchParams(params).toString()}`, { ...options, token });

export const getAuditSummary = (token, options = {}) =>
  apiClient.get(ADMIN_PHASE5_ENDPOINTS.auditSummary, { ...options, token });

export const getAuditLog = (token, id, options = {}) =>
  apiClient.get(ADMIN_PHASE5_ENDPOINTS.auditLog(id), { ...options, token });
