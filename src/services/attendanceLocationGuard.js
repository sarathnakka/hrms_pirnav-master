export const ATTENDANCE_LOCATION_MAX_AGE_MS = 30000;
export const ATTENDANCE_LOCATION_MAX_ACCURACY_METERS = 200;

export const MOCK_LOCATION_STATUS = {
  DETECTED: 'mocked',
  NOT_DETECTED: 'not-detected',
  UNKNOWN: 'unknown',
};

export function getMockLocationStatus(mocked) {
  if (mocked === true || mocked === MOCK_LOCATION_STATUS.DETECTED) {
    return MOCK_LOCATION_STATUS.DETECTED;
  }
  if (mocked === false || mocked === MOCK_LOCATION_STATUS.NOT_DETECTED) {
    return MOCK_LOCATION_STATUS.NOT_DETECTED;
  }
  return MOCK_LOCATION_STATUS.UNKNOWN;
}

function isFiniteCoordinate(value) {
  return value !== null && value !== '' && Number.isFinite(Number(value));
}

export function validateAttendanceLocationContext(
  context,
  {
    now = Date.now(),
    maxAgeMs = ATTENDANCE_LOCATION_MAX_AGE_MS,
    maxAccuracyMeters = ATTENDANCE_LOCATION_MAX_ACCURACY_METERS,
    requireTimestamp = true,
  } = {}
) {
  const latitude = context?.latitude;
  const longitude = context?.longitude;
  const accuracy = context?.accuracy;
  const capturedAt = Number(context?.capturedAt);
  const mockLocationStatus = getMockLocationStatus(
    context?.mockLocationStatus ?? context?.mocked
  );

  if (mockLocationStatus === MOCK_LOCATION_STATUS.DETECTED) {
    return {
      valid: false,
      code: 'MOCK_LOCATION_DETECTED',
      message: 'Simulated location detected. Turn off mock location services and try again.',
      mockLocationStatus,
    };
  }

  if (
    !isFiniteCoordinate(latitude) ||
    !isFiniteCoordinate(longitude) ||
    Number(latitude) < -90 ||
    Number(latitude) > 90 ||
    Number(longitude) < -180 ||
    Number(longitude) > 180
  ) {
    return {
      valid: false,
      code: 'LOCATION_COORDINATES_INVALID',
      message: 'Unable to verify your current GPS coordinates. Please try again.',
      mockLocationStatus,
    };
  }

  if (
    accuracy === null ||
    accuracy === undefined ||
    accuracy === '' ||
    !Number.isFinite(Number(accuracy)) ||
    Number(accuracy) < 0
  ) {
    return {
      valid: false,
      code: 'LOCATION_ACCURACY_INVALID',
      message: 'Unable to verify GPS accuracy. Please try again.',
      mockLocationStatus,
    };
  }

  if (Number.isFinite(Number(accuracy)) && Number(accuracy) > maxAccuracyMeters) {
    return {
      valid: false,
      code: 'LOCATION_ACCURACY_TOO_LOW',
      message: 'Location accuracy too low',
      mockLocationStatus,
    };
  }

  if (requireTimestamp) {
    const ageMs = now - capturedAt;
    if (!Number.isFinite(capturedAt) || capturedAt <= 0 || ageMs < 0 || ageMs > maxAgeMs) {
      return {
        valid: false,
        code: 'LOCATION_STALE',
        message: 'Your GPS location is no longer current. Please try again.',
        mockLocationStatus,
      };
    }
  }

  return {
    valid: true,
    code: 'LOCATION_ACCEPTED',
    mockLocationStatus,
  };
}
