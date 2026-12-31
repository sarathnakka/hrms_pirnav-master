import Constants from 'expo-constants';

import {
  computeAttendanceRequestHash,
  createAttendanceEvidenceSnapshot,
  getAttendanceDeviceIdHash,
  normalizeAttendanceType,
} from './attendanceIntegrityHash';
import { requestIntegrityToken } from './attendanceIntegrityProvider';
import { getAttendanceNetworkEvidence } from './attendanceNetworkEvidence';
import {
  createAttendanceSecurityChallenge,
  verifyAttendanceSecurity,
} from './attendanceSecurityApi';

export function isSecurityAuthorizationUsable(security, now = Date.now()) {
  return Boolean(
    security?.securityAttemptId &&
    security?.securityAuthorizationToken &&
    Number(security?.authorizationExpiresAt) > now
  );
}

export function getAttendanceSecurityMutationFields(
  attempt,
  { allowContinuation = false, now = Date.now() } = {}
) {
  const security = attempt?.security;
  const authorizationIsCurrent = allowContinuation
    ? Number(attempt?.continuationExpiresAt) > now
    : isSecurityAuthorizationUsable(security, now);
  if (
    !authorizationIsCurrent ||
    !security?.securityAttemptId ||
    !security?.securityAuthorizationToken ||
    !attempt?.idempotencyKey
  ) {
    return {
      success: false,
      code: 'SECURITY_AUTHORIZATION_EXPIRED',
      message: 'Your verification expired. Please start again.',
    };
  }
  return {
    success: true,
    fields: {
      securityAttemptId: security.securityAttemptId,
      securityAuthorizationToken: security.securityAuthorizationToken,
      idempotencyKey: attempt.idempotencyKey,
    },
  };
}

export function isMatchingSecurityAttempt(attempt, responseAttemptId) {
  return Boolean(
    attempt?.security?.securityAttemptId &&
    String(attempt.security.securityAttemptId).toLowerCase() ===
      String(responseAttemptId || '').trim().toLowerCase()
  );
}

export async function authorizeAttendanceSecurity({
  attendanceType,
  getValidatedLocation,
  isCurrent = () => true,
  deviceIdHashProvider = getAttendanceDeviceIdHash,
  challengeProvider = createAttendanceSecurityChallenge,
  integrityProvider = requestIntegrityToken,
  networkEvidenceProvider = getAttendanceNetworkEvidence,
  verificationProvider = verifyAttendanceSecurity,
}) {
  const normalizedType = normalizeAttendanceType(attendanceType);
  const deviceIdHash = await deviceIdHashProvider();
  if (!isCurrent()) return { success: false, cancelled: true };

  const challengeResult = await challengeProvider({
    attendanceType: normalizedType,
    deviceIdHash,
    appVersion: Constants.expoConfig?.version || '',
  });
  if (!challengeResult.success || !isCurrent()) {
    return isCurrent() ? challengeResult : { success: false, cancelled: true };
  }

  const locationResult = await getValidatedLocation();
  if (!locationResult?.success || !isCurrent()) {
    return isCurrent() ? locationResult : { success: false, cancelled: true };
  }

  let evidence;
  let requestHash;
  try {
    evidence = createAttendanceEvidenceSnapshot(locationResult.location);
    ({ requestHash } = await computeAttendanceRequestHash({
      attemptId: challengeResult.data.attemptId,
      challengeNonce: challengeResult.data.challengeNonce,
      attendanceType: normalizedType,
      platform: 'Android',
      evidence,
      deviceIdHash,
    }));
  } catch {
    return {
      success: false,
      code: 'REQUEST_HASH_FAILED',
      message: 'Attendance security could not verify this location. Please try again.',
    };
  }
  if (!isCurrent()) return { success: false, cancelled: true };

  let integrityToken = '';
  if (challengeResult.data.requireIntegrityToken) {
    try {
      const integrityResult = await integrityProvider(requestHash);
      if (!integrityResult?.success || !integrityResult.token) {
        return {
          success: false,
          code: 'INTEGRITY_TOKEN_MISSING',
          message: 'Unable to verify this device right now. Please try again.',
        };
      }
      integrityToken = integrityResult.token;
    } catch {
      return {
        success: false,
        code: 'INTEGRITY_UNAVAILABLE',
        message: 'Unable to verify this device right now. Please try again.',
      };
    }
  }
  if (!isCurrent()) return { success: false, cancelled: true };

  const networkEvidence = await networkEvidenceProvider();
  if (!isCurrent()) return { success: false, cancelled: true };

  const verificationResult = await verificationProvider({
    attemptId: challengeResult.data.attemptId,
    platform: 'Android',
    latitude: evidence.latitude,
    longitude: evidence.longitude,
    accuracyMeters: evidence.accuracyMeters,
    locationTimestampMs: evidence.locationTimestampMs,
    isMockLocationReported: evidence.isMockLocationReported,
    integrityToken,
    deviceIdHash,
    appVersion: Constants.expoConfig?.version || '',
    faceVerificationSessionId: null,
    isVpnOrProxyDetected: networkEvidence.isVpnOrProxyDetected,
    networkTransport: networkEvidence.networkTransport,
  });
  if (!verificationResult.success || !isCurrent()) {
    return isCurrent() ? verificationResult : { success: false, cancelled: true };
  }

  const boundLocation = Object.freeze({
    ...locationResult.location,
    latitude: evidence.latitude,
    longitude: evidence.longitude,
    accuracy: evidence.accuracyMeters,
    capturedAt: evidence.locationTimestampMs,
    mockLocationStatus: locationResult.location.mockLocationStatus,
  });

  return {
    success: true,
    security: Object.freeze({
      securityAttemptId: verificationResult.data.attemptId,
      securityAuthorizationToken: verificationResult.data.securityAuthorizationToken,
      authorizationExpiresAt: verificationResult.data.expiresAt,
      effectiveMode: verificationResult.data.effectiveMode,
      attendanceMode: verificationResult.data.attendanceMode,
      locationResult: Object.freeze({ ...locationResult, location: boundLocation }),
    }),
  };
}
