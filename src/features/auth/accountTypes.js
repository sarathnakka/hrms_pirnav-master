export const ACCOUNT_TYPES = Object.freeze({
  EMPLOYEE: 'Employee',
  ADMIN: 'Admin',
});

export const DEFAULT_ACCOUNT_TYPE = ACCOUNT_TYPES.EMPLOYEE;

export function normalizeAccountType(value) {
  const normalized = String(value || '').trim().toLowerCase();

  if (normalized === 'admin') return ACCOUNT_TYPES.ADMIN;
  if (normalized === 'employee') return ACCOUNT_TYPES.EMPLOYEE;

  return null;
}

export function isAdminAccountType(value) {
  return normalizeAccountType(value) === ACCOUNT_TYPES.ADMIN;
}
