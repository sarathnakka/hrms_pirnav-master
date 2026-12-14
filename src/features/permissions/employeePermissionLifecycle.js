import { ACCOUNT_TYPES } from '../auth/accountTypes';

export const EMPLOYEE_PERMISSION_REFRESH_INTERVAL_MS = 5 * 60 * 1000;

export function createEmployeePermissionSessionKey(accountType, token) {
  return accountType === ACCOUNT_TYPES.EMPLOYEE && token ? `${accountType}:${token}` : '';
}

export function isCurrentEmployeePermissionRequest({
  requestId,
  currentRequestId,
  sessionKey,
  currentSessionKey,
  aborted = false,
}) {
  return Boolean(
    !aborted &&
    sessionKey &&
    requestId === currentRequestId &&
    sessionKey === currentSessionKey
  );
}

export function shouldRefreshEmployeePermissions(lastLoadedAt, now = Date.now()) {
  return !Number.isFinite(lastLoadedAt) ||
    lastLoadedAt <= 0 ||
    now - lastLoadedAt >= EMPLOYEE_PERMISSION_REFRESH_INTERVAL_MS;
}
