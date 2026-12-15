import { ACCOUNT_TYPES } from '../auth/accountTypes';

function text(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

export function getAdminDashboardIdentity(accountType, token, user) {
  if (accountType !== ACCOUNT_TYPES.ADMIN || !text(token)) return null;

  const adminId = text(user?.id ?? user?.Id);
  if (!adminId) return null;

  return {
    adminId,
    organizationId: text(user?.organizationId ?? user?.OrganizationId),
  };
}

export function hasOrganizationDashboardScope(identity) {
  const organizationId = Number(identity?.organizationId);
  return Number.isFinite(organizationId) && organizationId > 0;
}

export function createAdminDashboardSessionKey(accountType, token, user) {
  const identity = getAdminDashboardIdentity(accountType, token, user);
  if (!identity) return '';
  return `${identity.adminId}:${identity.organizationId || 'none'}:${token}`;
}

export function claimAdminDashboardRequest(inFlightRef, requestIdRef, sessionKey) {
  if (!sessionKey || inFlightRef.current) return null;

  const request = {
    id: requestIdRef.current + 1,
    sessionKey,
  };
  requestIdRef.current = request.id;
  inFlightRef.current = request;
  return request;
}

export function isCurrentAdminDashboardRequest(inFlightRef, requestIdRef, request, sessionKey) {
  return Boolean(
    request &&
    sessionKey &&
    request.sessionKey === sessionKey &&
    requestIdRef.current === request.id &&
    inFlightRef.current?.id === request.id
  );
}

export function releaseAdminDashboardRequest(inFlightRef, request) {
  if (!request || inFlightRef.current?.id !== request.id) return false;
  inFlightRef.current = null;
  return true;
}

export function invalidateAdminDashboardRequests(inFlightRef, requestIdRef) {
  requestIdRef.current += 1;
  inFlightRef.current = null;
}
