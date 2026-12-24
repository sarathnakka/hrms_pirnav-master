import Constants from 'expo-constants';
import { Platform } from 'react-native';

let providerPromise = null;
let tokenRequestPromise = null;

function getCloudProjectNumber() {
  return String(
    Constants.expoConfig?.extra?.attendanceSecurity?.googleCloudProjectNumber || ''
  ).trim();
}

function getIntegrityModule() {
  return require('@expo/app-integrity');
}

function isProviderInvalid(error) {
  const value = `${error?.code || ''} ${error?.message || ''}`.toLowerCase();
  return value.includes('provider') && (value.includes('invalid') || value.includes('expired'));
}

export async function prepareIntegrityProvider() {
  if (Platform.OS !== 'android') {
    return { success: false, unsupported: true };
  }
  const cloudProjectNumber = getCloudProjectNumber();
  if (!/^\d+$/.test(cloudProjectNumber)) {
    throw new Error('Android attendance integrity is not configured.');
  }
  if (!providerPromise) {
    providerPromise = getIntegrityModule()
      .prepareIntegrityTokenProviderAsync(cloudProjectNumber)
      .catch((error) => {
        providerPromise = null;
        throw error;
      });
  }
  await providerPromise;
  return { success: true };
}

async function requestOnce(requestHash) {
  await prepareIntegrityProvider();
  return getIntegrityModule().requestIntegrityCheckAsync(requestHash);
}

export async function requestIntegrityToken(requestHash) {
  if (Platform.OS !== 'android') return { success: false, unsupported: true, token: '' };
  if (!requestHash) throw new Error('Attendance integrity request hash is required.');
  if (tokenRequestPromise) throw new Error('Another attendance integrity request is already in progress.');

  tokenRequestPromise = (async () => {
    try {
      return await requestOnce(requestHash);
    } catch (error) {
      if (!isProviderInvalid(error)) throw error;
      providerPromise = null;
      return requestOnce(requestHash);
    }
  })();

  try {
    const token = String(await tokenRequestPromise || '').trim();
    if (!token) throw new Error('Device integrity verification did not return a token.');
    return { success: true, token };
  } finally {
    tokenRequestPromise = null;
  }
}

export function resetIntegrityProviderForTests() {
  providerPromise = null;
  tokenRequestPromise = null;
}
