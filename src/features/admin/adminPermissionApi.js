import { apiClient } from '../../services/apiClient';

export function getAdminAllowedModules(token, options = {}) {
  return apiClient.get('/api/AdminPermission/allowed-modules', {
    ...options,
    token,
  });
}
