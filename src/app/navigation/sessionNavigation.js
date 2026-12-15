import { ACCOUNT_TYPES, normalizeAccountType } from '../../features/auth/accountTypes';

export const SESSION_NAVIGATION_TARGETS = Object.freeze({
  EMPLOYEE: 'employee',
  ADMIN: 'admin',
  LOGIN: 'login',
});

export function getSessionNavigationTarget(isAuthenticated, accountType) {
  if (!isAuthenticated) return SESSION_NAVIGATION_TARGETS.LOGIN;

  const normalizedType = normalizeAccountType(accountType);
  if (normalizedType === ACCOUNT_TYPES.ADMIN) return SESSION_NAVIGATION_TARGETS.ADMIN;
  if (normalizedType === ACCOUNT_TYPES.EMPLOYEE) return SESSION_NAVIGATION_TARGETS.EMPLOYEE;

  return SESSION_NAVIGATION_TARGETS.LOGIN;
}
