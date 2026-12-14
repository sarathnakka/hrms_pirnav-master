export function isUsableAttendanceLocation(result, {
  now = Date.now(),
  maxAgeMs = 30000,
  maxAccuracyMeters = 200,
} = {}) {
  const location = result?.location;
  const accuracy = Number(location?.accuracy || 0);
  const ageMs = now - Number(result?.capturedAt || 0);

  return Boolean(
    result?.success &&
    Number.isFinite(Number(location?.latitude)) &&
    Number.isFinite(Number(location?.longitude)) &&
    (!accuracy || accuracy <= maxAccuracyMeters) &&
    ageMs >= 0 &&
    ageMs <= maxAgeMs
  );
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
