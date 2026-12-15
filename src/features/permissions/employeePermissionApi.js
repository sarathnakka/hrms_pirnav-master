import { apiClient } from '../../services/apiClient';

export const EMPLOYEE_PERMISSION_ENDPOINT = '/api/Permission';

export function getEmployeeEffectivePermissions(token, options = {}) {
  return apiClient.get(EMPLOYEE_PERMISSION_ENDPOINT, { ...options, token });
}
