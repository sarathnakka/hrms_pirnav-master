import * as Location from 'expo-location';
import { Alert } from 'react-native';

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

export async function getCurrentLocation({
  requestPermission = true,
  showAlerts = true,
  addressWaitMs = Number.POSITIVE_INFINITY,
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

    const gpsStartedAt = Date.now();
    emitLocationStage(onStage, 'gps-start');
    const locationData = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.High,
    });

    if (!locationData || !locationData.coords) {
      if (showAlerts) {
        Alert.alert('Location Error', 'Unable to acquire GPS coordinates. Please try again.');
      }
      return { success: false, message: 'Unable to get location' };
    }

    const { latitude, longitude, accuracy } = locationData.coords;
    const capturedAt = Date.now();
    const gpsDetails = {
      durationMs: capturedAt - gpsStartedAt,
      accuracyAccepted: !accuracy || accuracy <= 200,
    };
    emitLocationStage(onStage, 'gps-end', gpsDetails);
    emitLocationStage(onStage, 'gps-fix', gpsDetails);

    // Check accuracy threshold (>200 meters warning)
    if (accuracy && accuracy > 200) {
      if (showAlerts) {
        Alert.alert(
          'Low Location Accuracy',
          `GPS accuracy is too low (${Math.round(accuracy)}m). Please move to an open area with better GPS signal.`
        );
      }
      return { success: false, message: 'Location accuracy too low', accuracy };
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
      location: {
        latitude,
        longitude,
        accuracy: accuracy ? Math.round(accuracy) : 10,
        address,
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
