import { ACCOUNT_TYPES, normalizeAccountType } from '../auth/accountTypes';

export function shouldInitializeEmployeePush(isAuthenticated, accountType) {
  return Boolean(
    isAuthenticated && normalizeAccountType(accountType) === ACCOUNT_TYPES.EMPLOYEE
  );
}
