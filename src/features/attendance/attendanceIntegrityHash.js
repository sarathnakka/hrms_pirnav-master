import * as Crypto from 'expo-crypto';

import { getInstallationId } from '../../services/installationIdService';
import { MOCK_LOCATION_STATUS } from '../../services/attendanceLocationGuard';

export const ATTENDANCE_CANONICAL_TEMPLATE =
  'ATTENDANCE_V1|{attemptId}|{challengeNonce}|{attendanceType}|{platform}|{latitude:F6}|{longitude:F6}|{accuracyMeters:F2}|{locationTimestampMs}|{deviceIdHash}';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function expandNumber(value) {
  const text = String(value).toLowerCase();
  const negative = text.startsWith('-');
  const unsigned = negative ? text.slice(1) : text;
  const [mantissa, exponentText = '0'] = unsigned.split('e');
  const exponent = Number(exponentText);
  const [whole = '0', fraction = ''] = mantissa.split('.');
  const digits = `${whole}${fraction}`.replace(/^0+(?=\d)/, '') || '0';
  const decimalPosition = whole.length + exponent;

  if (decimalPosition <= 0) {
    return { negative, whole: '0', fraction: `${'0'.repeat(-decimalPosition)}${digits}` };
  }
  if (decimalPosition >= digits.length) {
    return { negative, whole: `${digits}${'0'.repeat(decimalPosition - digits.length)}`, fraction: '' };
  }
  return {
    negative,
    whole: digits.slice(0, decimalPosition),
    fraction: digits.slice(decimalPosition),
  };
}

export function formatDotNetFixed(value, fractionDigits) {
  if (!Number.isFinite(Number(value))) throw new Error('Canonical numeric evidence must be finite.');
  if (!Number.isInteger(fractionDigits) || fractionDigits < 0) {
    throw new Error('Canonical precision must be a non-negative integer.');
  }

  const parts = expandNumber(Number(value));
  const paddedFraction = parts.fraction.padEnd(fractionDigits + 1, '0');
  const keptFraction = paddedFraction.slice(0, fractionDigits);
  const discarded = paddedFraction.slice(fractionDigits);
  const combined = `${parts.whole}${keptFraction}`.replace(/^0+(?=\d)/, '') || '0';
  const firstDiscarded = Number(discarded[0] || 0);
  const shouldRoundUp = firstDiscarded >= 5;
  const rounded = (BigInt(combined) + (shouldRoundUp ? 1n : 0n)).toString();
  const fixedDigits = rounded.padStart(fractionDigits + 1, '0');
  const whole = fractionDigits ? fixedDigits.slice(0, -fractionDigits) : fixedDigits;
  const fraction = fractionDigits ? fixedDigits.slice(-fractionDigits) : '';
  const isZero = /^0+$/.test(fixedDigits);
  return `${parts.negative && !isZero ? '-' : ''}${whole}${fractionDigits ? `.${fraction}` : ''}`;
}

export function normalizeAttendanceType(value) {
  if (value === 'checkin' || value === 'CheckIn') return 'CheckIn';
  if (value === 'checkout' || value === 'CheckOut') return 'CheckOut';
  throw new Error('Attendance type must be CheckIn or CheckOut.');
}

export function normalizeAttemptId(value) {
  const attemptId = String(value || '').trim().toLowerCase();
  if (!UUID_PATTERN.test(attemptId)) throw new Error('Attendance security attempt ID is invalid.');
  return attemptId;
}

export function createAttendanceEvidenceSnapshot(location) {
  const latitudeText = formatDotNetFixed(location?.latitude, 6);
  const longitudeText = formatDotNetFixed(location?.longitude, 6);
  const accuracyText = formatDotNetFixed(location?.accuracy, 2);
  const locationTimestampMs = Number(location?.capturedAt);
  if (!Number.isSafeInteger(locationTimestampMs) || locationTimestampMs <= 0) {
    throw new Error('Attendance location timestamp is invalid.');
  }

  const mockStatus = location?.mockLocationStatus;
  const isMockLocationReported = mockStatus === MOCK_LOCATION_STATUS.DETECTED
    ? true
    : mockStatus === MOCK_LOCATION_STATUS.NOT_DETECTED
      ? false
      : null;

  return Object.freeze({
    latitude: Number(latitudeText),
    longitude: Number(longitudeText),
    accuracyMeters: Number(accuracyText),
    latitudeText,
    longitudeText,
    accuracyText,
    locationTimestampMs,
    isMockLocationReported,
  });
}

export function buildAttendanceCanonicalString({
  attemptId,
  challengeNonce,
  attendanceType,
  platform = 'Android',
  evidence,
  deviceIdHash = '',
}) {
  const normalizedAttemptId = normalizeAttemptId(attemptId);
  const nonce = String(challengeNonce || '');
  if (!nonce) throw new Error('Attendance security challenge nonce is missing.');
  if (platform !== 'Android') throw new Error('Android attendance integrity requires the Android platform.');

  return [
    'ATTENDANCE_V1',
    normalizedAttemptId,
    nonce,
    normalizeAttendanceType(attendanceType),
    platform,
    evidence.latitudeText ?? formatDotNetFixed(evidence.latitude, 6),
    evidence.longitudeText ?? formatDotNetFixed(evidence.longitude, 6),
    evidence.accuracyText ?? formatDotNetFixed(evidence.accuracyMeters, 2),
    String(evidence.locationTimestampMs),
    String(deviceIdHash || '').trim().toLowerCase(),
  ].join('|');
}

export function base64ToBase64Url(value) {
  return String(value || '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export async function computeAttendanceRequestHash(input, digest = Crypto.digestStringAsync) {
  const canonical = buildAttendanceCanonicalString(input);
  const base64 = await digest(Crypto.CryptoDigestAlgorithm.SHA256, canonical, {
    encoding: Crypto.CryptoEncoding.BASE64,
  });
  return { canonical, requestHash: base64ToBase64Url(base64) };
}

export async function getAttendanceDeviceIdHash() {
  try {
    const installationId = await getInstallationId();
    return String(await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      installationId,
      { encoding: Crypto.CryptoEncoding.HEX }
    )).toLowerCase();
  } catch {
    return '';
  }
}
