import { apiClient } from '../../services/apiClient';
import { getUserSession } from '../auth/authStorage';

export const FACE_CONSENT_VERSION = '1.0';

const FACE_ENDPOINTS = {
  status: '/api/FaceRecognition/status',
  register: '/api/FaceRecognition/register',
  verify: '/api/FaceRecognition/verify',
};

const ERROR_MESSAGES = {
  CONSENT_REQUIRED: 'Accept the biometric privacy notice before registering.',
  BLINK_CHALLENGE_REQUIRED: 'Complete the double-blink check before registering.',
  BLINK_NOT_VERIFIED: 'Complete two natural blinks and try again.',
  FACE_NOT_REGISTERED: 'Register your face before marking attendance.',
  FACE_PROFILE_REVOKED: 'Your face profile has been revoked. Contact HR or Admin.',
  FACE_PROFILE_INACTIVE: 'Face re-registration is required before attendance.',
  REREGISTRATION_REQUIRED: 'Face re-registration is required before attendance.',
  FACE_MISMATCH: 'Your face did not match the registered profile. Please try again.',
  NO_FACE_DETECTED: 'No face was detected. Use clear lighting and try again.',
  MULTIPLE_FACES_DETECTED: 'Only one person may be visible during verification.',
  LOW_IMAGE_QUALITY: 'The image was unclear. Hold steady in better lighting and retry.',
  RATE_LIMITED: 'Too many verification attempts. Wait briefly and try again.',
  SESSION_EXPIRED: 'Face verification expired. Please verify again.',
  TICKET_REUSED: 'This verification has already been used. Please verify again.',
};

async function getToken() {
  const session = await getUserSession();
  return session.token;
}

function getErrorResult(error, fallback) {
  const code = error?.data?.errorCode || error?.data?.ErrorCode || error?.code;
  return {
    success: false,
    status: error?.status,
    code,
    data: error?.data,
    message:
      ERROR_MESSAGES[code] ||
      error?.data?.message ||
      error?.message ||
      fallback,
  };
}

function appendImage(formData, fieldName, selfie, fallbackName) {
  if (!selfie?.uri) throw new Error('A captured face image is required.');
  formData.append(fieldName, {
    uri: selfie.uri,
    name: selfie.name || selfie.fileName || fallbackName,
    type: selfie.type || selfie.mimeType || 'image/jpeg',
  });
}

export async function getFaceStatus(options = {}) {
  try {
    const token = await getToken();
    const data = await apiClient.get(FACE_ENDPOINTS.status, {
      token,
      signal: options.signal,
      timeout: 15000,
    });
    return { success: true, data };
  } catch (error) {
    return getErrorResult(error, 'Unable to load face registration status.');
  }
}

export async function registerFace({
  selfie,
  consentAccepted,
  consentVersion = FACE_CONSENT_VERSION,
  blinkVerified,
  blinkCount,
}, options = {}) {
  try {
    const token = await getToken();
    const formData = new FormData();
    formData.append('ConsentAccepted', String(Boolean(consentAccepted)));
    formData.append('ConsentVersion', String(consentVersion));
    formData.append('BlinkVerified', String(Boolean(blinkVerified)));
    formData.append('BlinkCount', String(Number(blinkCount || 0)));
    appendImage(formData, 'ApprovedImage', selfie, 'face-registration-approved.jpg');

    console.log('[FaceRecognitionApi]', {
      action: 'register',
      name: selfie?.name || selfie?.fileName || 'face-registration-approved.jpg',
      type: selfie?.type || selfie?.mimeType || 'image/jpeg',
      size: Number(selfie?.size || 0),
      blinkCount: Number(blinkCount || 0),
    });

    const data = await apiClient.post(FACE_ENDPOINTS.register, formData, {
      token,
      signal: options.signal,
      timeout: 45000,
      onLifecycleEvent: options.onLifecycleEvent,
    });
    console.log('[FaceRecognitionApi]', { action: 'register-success', message: data?.message || '' });
    return { success: true, data, message: data?.message };
  } catch (error) {
    const result = getErrorResult(error, 'Face registration failed. Please try again.');
    console.log('[FaceRecognitionApi Error]', {
      action: 'register',
      status: result.status || null,
      code: result.code || null,
      message: result.message,
    });
    return result;
  }
}

export async function verifyFace({
  selfie,
  attendanceType,
  blinkVerified,
  blinkCount,
}, options = {}) {
  try {
    const token = await getToken();
    const formData = new FormData();
    formData.append('AttendanceType', attendanceType);
    formData.append('BlinkVerified', String(Boolean(blinkVerified)));
    formData.append('BlinkCount', String(Number(blinkCount || 0)));
    appendImage(formData, 'CapturedImage', selfie, 'face-verification-capture.jpg');

    console.log('[FaceRecognitionApi]', {
      action: 'verify',
      attendanceType,
      name: selfie?.name || selfie?.fileName || 'face-verification-capture.jpg',
      type: selfie?.type || selfie?.mimeType || 'image/jpeg',
      size: Number(selfie?.size || 0),
      blinkCount: Number(blinkCount || 0),
    });

    const data = await apiClient.post(FACE_ENDPOINTS.verify, formData, {
      token,
      signal: options.signal,
      timeout: 45000,
      onLifecycleEvent: options.onLifecycleEvent,
    });
    const verificationId = data?.verificationId || data?.VerificationId;
    const verified = data?.verified === true || data?.Verified === true;
    console.log('[FaceRecognitionApi]', {
      action: 'verify-response',
      attendanceType,
      verified,
      hasVerificationId: Boolean(verificationId),
      message: data?.message || '',
    });
    if (!verified || !verificationId) {
      return {
        success: false,
        code: 'VERIFICATION_FAILED',
        message: data?.message || 'Face verification was not confirmed.',
        data,
      };
    }
    return { success: true, data, verificationId };
  } catch (error) {
    const result = getErrorResult(error, 'Face identity verification failed. Please try again.');
    console.log('[FaceRecognitionApi Error]', {
      action: 'verify',
      attendanceType,
      status: result.status || null,
      code: result.code || null,
      message: result.message,
    });
    return result;
  }
}
