import { validateAttendanceLocationContext } from '../../services/attendanceLocationGuard';

export function isUsableAttendanceLocation(result, {
  now = Date.now(),
  maxAgeMs = 30000,
  maxAccuracyMeters = 200,
} = {}) {
  if (!result?.success) return false;
  return validateAttendanceLocationContext(
    {
      ...result.location,
      capturedAt: result.capturedAt ?? result.location?.capturedAt,
      mockLocationStatus:
        result.mockLocationStatus ?? result.location?.mockLocationStatus,
    },
    { now, maxAgeMs, maxAccuracyMeters }
  ).valid;
}

export function getOrCreateAttemptLocationPromise(attempt, key, factory) {
  if (!attempt[key]) {
    attempt[key] = Promise.resolve().then(factory);
  }
  return attempt[key];
}

export async function waitForAttendancePrerequisites({
  verificationPromise,
  locationPromise,
  isCurrent = () => true,
}) {
  const [verification, location] = await Promise.all([
    verificationPromise,
    locationPromise,
  ]);

  if (!isCurrent()) return { success: false, cancelled: true };
  if (!verification?.success || !verification?.verificationId) {
    return { success: false, reason: 'verification' };
  }
  if (!location?.success) return { success: false, reason: 'location' };

  return { success: true, verification, location };
}
