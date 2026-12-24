import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

const INSTALLATION_ID_KEY = 'peoplehrsync_installation_id';

let installationIdPromise = null;

export async function getStoredInstallationId() {
  return String(await SecureStore.getItemAsync(INSTALLATION_ID_KEY) || '').trim();
}

export async function getInstallationId() {
  if (!installationIdPromise) {
    installationIdPromise = (async () => {
      const storedInstallationId = await getStoredInstallationId();
      if (storedInstallationId) return storedInstallationId;

      const installationId = Crypto.randomUUID();
      await SecureStore.setItemAsync(INSTALLATION_ID_KEY, installationId);
      return installationId;
    })().catch((error) => {
      installationIdPromise = null;
      throw error;
    });
  }

  return installationIdPromise;
}
