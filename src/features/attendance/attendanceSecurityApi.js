import { apiClient } from '../../services/apiClient';
import { getUserSession } from '../auth/authStorage';
import { ATTENDANCE_CANONICAL_TEMPLATE, normalizeAttendanceType, normalizeAttemptId } from './attendanceIntegrityHash';

const SECURITY_ERROR_MESSAGES = {
  MOCK_LOCATION_DETECTED: 'Simulated location detected. Turn off mock location services and try again.',
  OUT_OF_GEOFENCE: 'Your location is outside the approved attendance area.',
  CHALLENGE_EXPIRED: 'Your verification expired. Please start again.',
  SECURITY_AUTHORIZATION_EXPIRED: 'Your verification expired. Please start again.',
  CHALLENGE_REPLAYED: 'This attendance attempt is no longer valid. Please start again.',
  SECURITY_AUTHORIZATION_REUSED: 'This attendance attempt is no longer valid. Please refresh attendance.',
  INTEGRITY_UNAVAILABLE: 'Unable to verify this device right now. Please try again.',
  RATE_LIMIT_EXCEEDED: 'Too many verification attempts. Please wait and try again.',
  INTEGRITY_DEVICE_UNTRUSTED: 'Unable to verify this device for attendance.',
  INTEGRITY_APP_UNRECOGNIZED: 'Unable to verify this app installation for attendance.',
  INTEGRITY_PACKAGE_MISMATCH: 'Unable to verify this app installation for attendance.',
  INTEGRITY_REQUEST_HASH_MISMATCH: 'Attendance verification did not match this location. Please try again.',
  GPS_ACCURACY_EXCEEDED: 'Your GPS accuracy is too low. Move to an open area and try again.',
  STALE_LOCATION_FIX: 'Your location is no longer current. Please try again.',
};

function safeFailure(error, fallback) {
  const code = error?.data?.errorCode || error?.data?.ErrorCode || error?.code || '';
  return {
    success: false,
    status: error?.status,
    code,
    message: SECURITY_ERROR_MESSAGES[code] || fallback,
  };
}

function parseUtc(value) {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

export function validateChallengeResponse(data, expected = {}, now = Date.now()) {
  try {
    const attemptId = normalizeAttemptId(data?.attemptId);
    const expiresAt = parseUtc(data?.expiresAtUtc);
    const attendanceType = normalizeAttendanceType(data?.attendanceType);
    if (!String(data?.challengeNonce || '').trim()) throw new Error('missing-nonce');
    if (!expiresAt || expiresAt <= now) throw new Error('expired');
    if (expected.attendanceType && attendanceType !== normalizeAttendanceType(expected.attendanceType)) {
      throw new Error('type-mismatch');
    }
    if (String(data?.platform || '') !== (expected.platform || 'Android')) throw new Error('platform-mismatch');
    if (data?.canonicalHashTemplate && data.canonicalHashTemplate !== ATTENDANCE_CANONICAL_TEMPLATE) {
      throw new Error('template-mismatch');
    }
    return { success: true, data: { ...data, attemptId, attendanceType, expiresAt } };
  } catch {
    return { success: false, code: 'INVALID_CHALLENGE', message: 'Attendance security could not be started. Please try again.' };
  }
}

export async function createAttendanceSecurityChallenge({ attendanceType, deviceIdHash = '', appVersion = '' }) {
  try {
    const session = await getUserSession();
    const normalizedType = normalizeAttendanceType(attendanceType);
    const data = await apiClient.post('/api/AttendanceSecurity/challenge', {
      attendanceType: normalizedType,
      platform: 'Android',
      deviceIdHash,
      appVersion,
    }, { token: session.token, authSession: session });
    return validateChallengeResponse(data, { attendanceType: normalizedType, platform: 'Android' });
  } catch (error) {
    return safeFailure(error, 'Attendance security could not be started. Please try again.');
  }
}

export function validateSecurityAuthorization(data, attemptId, now = Date.now()) {
  try {
    const responseAttemptId = normalizeAttemptId(data?.attemptId);
    const expectedAttemptId = normalizeAttemptId(attemptId);
    const expiresAt = parseUtc(data?.authorizationExpiresAtUtc);
    if (responseAttemptId !== expectedAttemptId) throw new Error('attempt-mismatch');
    if (data?.authorized !== true) throw new Error('not-authorized');
    if (!String(data?.securityAuthorizationToken || '').trim()) throw new Error('missing-token');
    if (!expiresAt || expiresAt <= now) throw new Error('expired');
    return { success: true, data: { ...data, attemptId: responseAttemptId, expiresAt } };
  } catch {
    return { success: false, code: 'SECURITY_NOT_AUTHORIZED', message: 'Your location and device could not be verified. Please try again.' };
  }
}

export async function verifyAttendanceSecurity(request) {
  try {
    const session = await getUserSession();
    const data = await apiClient.post('/api/AttendanceSecurity/verify', request, {
      token: session.token,
      authSession: session,
    });
    return validateSecurityAuthorization(data, request.attemptId);
  } catch (error) {
    return safeFailure(error, 'Your location and device could not be verified. Please try again.');
  }
}
