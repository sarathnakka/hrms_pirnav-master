import * as Location from 'expo-location';
import { Alert } from 'react-native';
import {
  ATTENDANCE_LOCATION_MAX_ACCURACY_METERS,
  ATTENDANCE_LOCATION_MAX_AGE_MS,
  getMockLocationStatus,
  validateAttendanceLocationContext,
} from './attendanceLocationGuard';

const DEFAULT_GPS_WAIT_MS = 30000;

function formatAddress(place = {}) {
  return [
    place.name,
    place.street,
    place.district,
    place.city,
    place.region,
    place.postalCode,
    place.country,
  ]
    .map((value) => String(value || '').trim())
    .filter((value, index, values) => value && values.indexOf(value) === index)
    .join(', ');
}

function emitLocationStage(onStage, stage, details = {}) {
  if (typeof onStage !== 'function') return;

  try {
    onStage({ stage, at: Date.now(), ...details });
  } catch {
    // Diagnostics must never alter location behavior.
  }
}

export async function getLocationPermissionStatus() {
  return Location.getForegroundPermissionsAsync();
}

export async function requestLocationPermission() {
  return Location.requestForegroundPermissionsAsync();
}

async function resolveWithin(promise, waitMs) {
  if (!Number.isFinite(waitMs)) return promise;

  let timeoutId;
  try {
    return await Promise.race([
      promise,
      new Promise((resolve) => {
        timeoutId = setTimeout(() => resolve(''), Math.max(0, waitMs));
      }),
    ]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

async function resolveGpsWithin(promise, waitMs) {
  if (!Number.isFinite(waitMs)) return promise;

  let timeoutId;
  const timedOut = Symbol('gps-timeout');
  try {
    const result = await Promise.race([
      promise,
      new Promise((resolve) => {
        timeoutId = setTimeout(() => resolve(timedOut), Math.max(0, waitMs));
      }),
    ]);
    return result === timedOut ? null : result;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

function showLocationFailure(code, message, details = {}) {
  if (code === 'MOCK_LOCATION_DETECTED') {
    Alert.alert('Location Not Trusted', message);
    return;
  }
  if (code === 'LOCATION_SERVICES_DISABLED') {
    Alert.alert('Location Services Disabled', message);
    return;
  }
  if (code === 'LOCATION_PRECISE_PERMISSION_REQUIRED') {
    Alert.alert('Precise Location Required', message);
    return;
  }
  if (code === 'LOCATION_ACCURACY_TOO_LOW') {
    Alert.alert(
      'Low Location Accuracy',
      `GPS accuracy is too low (${Math.round(details.accuracy)}m). Please move to an open area with better GPS signal.`
    );
    return;
  }
  Alert.alert('Location Error', message);
}

export async function getCurrentLocation({
  requestPermission = true,
  showAlerts = true,
  addressWaitMs = Number.POSITIVE_INFINITY,
  gpsWaitMs = DEFAULT_GPS_WAIT_MS,
  maxAgeMs = ATTENDANCE_LOCATION_MAX_AGE_MS,
  maxAccuracyMeters = ATTENDANCE_LOCATION_MAX_ACCURACY_METERS,
  onStage,
} = {}) {
  try {
    const permissionStartedAt = Date.now();
    emitLocationStage(onStage, 'location-permission-start');
    const permissionResult = requestPermission
      ? await requestLocationPermission()
      : await getLocationPermissionStatus();
    const { status } = permissionResult;
    const permissionDetails = {
      granted: status === 'granted',
      permissionResult: status,
      durationMs: Date.now() - permissionStartedAt,
    };
    emitLocationStage(onStage, 'location-permission-end', permissionDetails);
    emitLocationStage(onStage, 'permission-result', permissionDetails);

    if (status !== 'granted') {
      if (showAlerts) {
        Alert.alert(
          'Permission Denied',
          'Location permission is required to mark attendance. Please enable location access in settings.'
        );
      }
      return {
        success: false,
        code: requestPermission ? 'LOCATION_PERMISSION_DENIED' : 'LOCATION_PERMISSION_REQUIRED',
        message: 'Location permission denied',
      };
    }

    if (permissionResult?.android?.accuracy && permissionResult.android.accuracy !== 'fine') {
      const failure = {
        success: false,
        code: 'LOCATION_PRECISE_PERMISSION_REQUIRED',
        message: 'Precise location access is required to mark attendance.',
      };
      if (showAlerts) showLocationFailure(failure.code, failure.message);
      return failure;
    }

    const servicesEnabled = typeof Location.hasServicesEnabledAsync === 'function'
      ? await Location.hasServicesEnabledAsync()
      : true;
    if (!servicesEnabled) {
      const failure = {
        success: false,
        code: 'LOCATION_SERVICES_DISABLED',
        message: 'Turn on location services and try again.',
      };
      if (showAlerts) showLocationFailure(failure.code, failure.message);
      return failure;
    }

    const gpsStartedAt = Date.now();
    emitLocationStage(onStage, 'gps-start');
    const locationData = await resolveGpsWithin(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      gpsWaitMs
    );

    if (!locationData || !locationData.coords) {
      const failure = {
        success: false,
        code: 'LOCATION_TIMEOUT',
        message: 'Unable to acquire a current GPS location. Please try again.',
      };
      if (showAlerts) showLocationFailure(failure.code, failure.message);
      return failure;
    }

    const { latitude, longitude, accuracy } = locationData.coords;
    const capturedAt = Number(locationData.timestamp);
    const mockLocationStatus = getMockLocationStatus(locationData.mocked);
    const validation = validateAttendanceLocationContext(
      { latitude, longitude, accuracy, capturedAt, mockLocationStatus },
      { maxAgeMs, maxAccuracyMeters }
    );
    const gpsDetails = {
      durationMs: Date.now() - gpsStartedAt,
      accuracyAccepted: validation.code !== 'LOCATION_ACCURACY_TOO_LOW',
    };
    emitLocationStage(onStage, 'gps-end', gpsDetails);
    emitLocationStage(onStage, 'gps-fix', gpsDetails);

    if (!validation.valid) {
      const failure = {
        success: false,
        code: validation.code,
        message: validation.message,
        accuracy,
        mockLocationStatus: validation.mockLocationStatus,
      };
      if (showAlerts) showLocationFailure(failure.code, failure.message, { accuracy });
      return failure;
    }

    const geocodeStartedAt = Date.now();
    emitLocationStage(onStage, 'reverse-geocode-start');
    let geocodeSettled = false;
    const addressPromise = Location.reverseGeocodeAsync({ latitude, longitude })
      .then((places) => {
        geocodeSettled = true;
        const address = formatAddress(places?.[0]);
        const details = {
          durationMs: Date.now() - geocodeStartedAt,
          addressAvailable: Boolean(address),
        };
        emitLocationStage(onStage, 'reverse-geocode-end', details);
        emitLocationStage(onStage, 'reverse-geocode', details);
        return address;
      })
      .catch(() => {
        geocodeSettled = true;
        const details = {
          durationMs: Date.now() - geocodeStartedAt,
          addressAvailable: false,
        };
        emitLocationStage(onStage, 'reverse-geocode-end', details);
        emitLocationStage(onStage, 'reverse-geocode', details);
        return '';
      });
    const address = await resolveWithin(addressPromise, addressWaitMs);
    if (!geocodeSettled) {
      emitLocationStage(onStage, 'reverse-geocode-wait-ended', {
        durationMs: Date.now() - geocodeStartedAt,
        addressAvailable: false,
      });
    }

    return {
      success: true,
      capturedAt,
      mockLocationStatus,
      location: {
        latitude,
        longitude,
        accuracy: accuracy ? Math.round(accuracy) : 10,
        address,
        capturedAt,
        mockLocationStatus,
      },
    };
  } catch (error) {
    emitLocationStage(onStage, 'location-error');
    if (showAlerts) {
      Alert.alert('Location Error', error.message || 'Failed to acquire location.');
    }
    return { success: false, message: error.message };
  }
}
