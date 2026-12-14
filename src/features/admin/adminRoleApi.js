import { apiClient } from '../../services/apiClient';

export const ADMIN_ROLE_ENDPOINTS = Object.freeze({
  roles: '/api/Roles',
  rolePermissions: (roleName) =>
    `/api/RolePermission/${encodeURIComponent(String(roleName || '').trim())}`,
  saveRolePermissions: '/api/RolePermission/save',
  roleEmployees: (roleName) =>
    `/api/RolePermission/employees/${encodeURIComponent(String(roleName || '').trim())}`,
  userPermissions: (employeeId) =>
    `/api/UserPermission/${encodeURIComponent(String(employeeId || '').trim())}`,
  saveUserPermissions: '/api/UserPermission',
});

export function getAdminRoles(token, options = {}) {
  return apiClient.get(ADMIN_ROLE_ENDPOINTS.roles, { ...options, token });
}

export function createAdminRole(token, payload, options = {}) {
  return apiClient.post(ADMIN_ROLE_ENDPOINTS.roles, payload, { ...options, token });
}

export function getRolePermissions(token, roleName, options = {}) {
  return apiClient.get(ADMIN_ROLE_ENDPOINTS.rolePermissions(roleName), { ...options, token });
}

export function saveRolePermissions(token, payload, options = {}) {
  return apiClient.post(ADMIN_ROLE_ENDPOINTS.saveRolePermissions, payload, {
    ...options,
    token,
  });
}

export function getEmployeesByRole(token, roleName, options = {}) {
  return apiClient.get(ADMIN_ROLE_ENDPOINTS.roleEmployees(roleName), { ...options, token });
}

export function getUserPermissions(token, employeeId, options = {}) {
  return apiClient.get(ADMIN_ROLE_ENDPOINTS.userPermissions(employeeId), { ...options, token });
}

export function saveUserPermissions(token, payload, options = {}) {
  return apiClient.post(ADMIN_ROLE_ENDPOINTS.saveUserPermissions, payload, {
    ...options,
    token,
  });
}
