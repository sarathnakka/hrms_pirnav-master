import { ACCOUNT_TYPES, normalizeAccountType } from './accountTypes';

const ROLE_CLAIM = 'http://schemas.microsoft.com/ws/2008/06/identity/claims/role';

function text(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function decodeBase64Url(value) {
  const normalized = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');

  if (typeof globalThis.atob === 'function') {
    return globalThis.atob(padded);
  }

  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let output = '';
  let buffer = 0;
  let bitCount = 0;

  for (const character of padded.replace(/=+$/, '')) {
    const index = alphabet.indexOf(character);
    if (index < 0) return '';
    buffer = (buffer << 6) | index;
    bitCount += 6;

    if (bitCount >= 8) {
      bitCount -= 8;
      output += String.fromCharCode((buffer >> bitCount) & 0xff);
    }
  }

  return output;
}

export function decodeJwtPayload(token) {
  const parts = text(token).split('.');
  if (parts.length !== 3) return null;

  try {
    return JSON.parse(decodeBase64Url(parts[1]));
  } catch {
    return null;
  }
}

function getClaim(payload, ...keys) {
  for (const key of keys) {
    const value = payload?.[key];
    if (value !== undefined && value !== null && text(value)) return value;
  }
  return null;
}

export function validateAdminIdentity(token, response) {
  const payload = decodeJwtPayload(token);
  const admin = response?.admin ?? response?.Admin ?? response?.data?.admin ?? null;
  const responseAdminId = text(admin?.id ?? admin?.Id);
  const responseRole = text(admin?.role ?? admin?.Role).toLowerCase();
  const tokenAdminId = text(getClaim(payload, 'AdminId', 'adminId'));
  const tokenRole = text(getClaim(payload, 'role', 'Role', ROLE_CLAIM)).toLowerCase();

  if (!payload || !admin || !responseAdminId) {
    return { valid: false, reason: 'Admin identity was not returned by the server.' };
  }

  if (responseRole !== 'admin' || tokenRole !== 'admin') {
    return { valid: false, reason: 'The returned identity is not an Admin account.' };
  }

  if (!tokenAdminId || tokenAdminId !== responseAdminId) {
    return { valid: false, reason: 'The returned Admin identity could not be verified.' };
  }

  if (admin?.isActive === false || admin?.IsActive === false) {
    return { valid: false, reason: 'This Admin account is inactive.' };
  }

  return {
    valid: true,
    user: {
      ...admin,
      id: admin?.id ?? admin?.Id,
      email: admin?.email ?? admin?.Email,
      fullName: admin?.fullName ?? admin?.FullName,
      role: admin?.role ?? admin?.Role,
      organizationId: admin?.organizationId ?? admin?.OrganizationId,
      organizationName: admin?.organizationName ?? admin?.OrganizationName,
      subscription: admin?.subscription ?? admin?.Subscription ?? null,
    },
  };
}

export function validateEmployeeIdentity(token, response = null) {
  const payload = decodeJwtPayload(token);
  const employeeId = text(getClaim(payload, 'EmployeeId', 'employeeId'));
  const tokenRole = text(getClaim(payload, 'role', 'Role', ROLE_CLAIM)).toLowerCase();

  if (!payload || !employeeId || !tokenRole) return false;

  if (response) {
    const responseEmployeeId = text(
      response?.employeeId ??
      response?.EmployeeId ??
      response?.data?.employeeId ??
      response?.data?.EmployeeId
    );
    if (!responseEmployeeId || responseEmployeeId !== employeeId) return false;
  }

  return tokenRole !== 'admin' && tokenRole !== 'superadmin';
}

export function isValidStoredSessionIdentity(accountType, user, token) {
  const normalizedType = normalizeAccountType(accountType);
  if (!normalizedType || !token || !user || typeof user !== 'object' || Array.isArray(user)) {
    return false;
  }

  if (normalizedType === ACCOUNT_TYPES.ADMIN) {
    return validateAdminIdentity(token, { admin: user }).valid;
  }

  return validateEmployeeIdentity(token, user);
}

export function resolveStoredAccountType(storedAccountType, user) {
  const explicitType = normalizeAccountType(storedAccountType);
  if (explicitType) return explicitType;

  if (!user || typeof user !== 'object' || Array.isArray(user)) return null;

  // Legacy mobile sessions were employee-only. An Employee may still carry an
  // AdminId tenant reference, so that field must never promote the session.
  return ACCOUNT_TYPES.EMPLOYEE;
}
