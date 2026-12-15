import * as SecureStore from 'expo-secure-store';
import { DEFAULT_ACCOUNT_TYPE, normalizeAccountType } from './accountTypes';
import { resolveStoredAccountType } from './sessionIdentity';

const TOKEN_KEY = 'pirnav_access_token';
const USER_KEY = 'pirnav_user';
const LOGIN_TIME_KEY = 'pirnav_login_time';
const ACCOUNT_TYPE_KEY = 'pirnav_account_type';
const REMEMBER_ME_KEY = 'pirnav_remember_me';
const REMEMBERED_EMAIL_KEY = 'pirnav_remembered_email';
const REMEMBERED_PASSWORD_KEY = 'pirnav_remembered_password';
const REMEMBERED_ACCOUNT_TYPE_KEY = 'pirnav_remembered_account_type';

export const SESSION_TIMEOUT_MS = 105 * 60 * 1000;

function normalizeToken(token) {
  return typeof token === 'string' ? token.trim() : '';
}

export function getSessionExpiryTime(session) {
  const loginTime = Number(session?.loginTime);

  if (!Number.isFinite(loginTime) || loginTime <= 0) {
    return null;
  }

  return loginTime + SESSION_TIMEOUT_MS;
}

export function isSessionExpired(session, now = Date.now()) {
  const expiryTime = getSessionExpiryTime(session);

  if (!expiryTime) {
    return true;
  }

  return now >= expiryTime;
}

export async function saveUserSession(token, user = {}, accountType = DEFAULT_ACCOUNT_TYPE) {
  const accessToken = normalizeToken(token);
  const normalizedAccountType = normalizeAccountType(accountType);

  if (!accessToken) {
    throw new Error('Cannot save an authenticated session without an access token.');
  }
  if (!normalizedAccountType) {
    throw new Error('Cannot save an authenticated session without a valid account type.');
  }

  try {
    const loginTime = Date.now();
    await SecureStore.setItemAsync(TOKEN_KEY, accessToken);
    await SecureStore.setItemAsync(USER_KEY, JSON.stringify(user || {}));
    await SecureStore.setItemAsync(LOGIN_TIME_KEY, String(loginTime));
    await SecureStore.setItemAsync(ACCOUNT_TYPE_KEY, normalizedAccountType);
    return { token: accessToken, user: user || {}, loginTime, accountType: normalizedAccountType };
  } catch {
    throw new Error('Unable to save your secure session. Please try signing in again.');
  }
}

export async function updateStoredUser(user = {}) {
  try {
    await SecureStore.setItemAsync(USER_KEY, JSON.stringify(user || {}));
    return true;
  } catch {
    throw new Error('Unable to update your secure session. Please try signing in again.');
  }
}

export async function getUserSession() {
  try {
    const token = normalizeToken(await SecureStore.getItemAsync(TOKEN_KEY));
    const userJson = await SecureStore.getItemAsync(USER_KEY);
    const loginTimeValue = await SecureStore.getItemAsync(LOGIN_TIME_KEY);
    const storedAccountType = await SecureStore.getItemAsync(ACCOUNT_TYPE_KEY);
    const loginTime = Number(loginTimeValue);

    if (!token) {
      return { token: null, user: null, loginTime: null, accountType: null };
    }

    let user = null;
    if (userJson) {
      try {
        user = JSON.parse(userJson);
      } catch {
        user = null;
      }
    }

    const accountType = resolveStoredAccountType(storedAccountType, user);
    if (!accountType) {
      return { token: null, user: null, loginTime: null, accountType: null };
    }

    return {
      token,
      user,
      loginTime: Number.isFinite(loginTime) && loginTime > 0 ? loginTime : null,
      accountType,
    };
  } catch {
    return { token: null, user: null, loginTime: null, accountType: null };
  }
}

export async function clearUserSession() {
  try {
    await Promise.all([
      SecureStore.deleteItemAsync(TOKEN_KEY),
      SecureStore.deleteItemAsync(USER_KEY),
      SecureStore.deleteItemAsync(LOGIN_TIME_KEY),
      SecureStore.deleteItemAsync(ACCOUNT_TYPE_KEY),
    ]);
    return true;
  } catch {
    throw new Error('Unable to clear your secure session. Please try again.');
  }
}

export async function removeLegacyRememberedPassword() {
  try {
    await SecureStore.deleteItemAsync(REMEMBERED_PASSWORD_KEY);
  } catch {
    // Legacy credential cleanup is best-effort and must not block authentication.
  }
}

export async function saveRememberedCredentials(email, accountTypeHint = null) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const normalizedHint = normalizeAccountType(accountTypeHint);

  if (!normalizedEmail) {
    throw new Error('Email is required to remember login details.');
  }

  const writes = [
    SecureStore.setItemAsync(REMEMBER_ME_KEY, 'true'),
    SecureStore.setItemAsync(REMEMBERED_EMAIL_KEY, normalizedEmail),
    SecureStore.deleteItemAsync(REMEMBERED_PASSWORD_KEY),
    normalizedHint
      ? SecureStore.setItemAsync(REMEMBERED_ACCOUNT_TYPE_KEY, normalizedHint)
      : SecureStore.deleteItemAsync(REMEMBERED_ACCOUNT_TYPE_KEY),
  ];

  await Promise.all(writes);
}

export async function getRememberedCredentials() {
  try {
    const [rememberValue, email, storedAccountTypeHint] = await Promise.all([
      SecureStore.getItemAsync(REMEMBER_ME_KEY),
      SecureStore.getItemAsync(REMEMBERED_EMAIL_KEY),
      SecureStore.getItemAsync(REMEMBERED_ACCOUNT_TYPE_KEY),
    ]);

    // Remove credentials written by older app versions without blocking login.
    removeLegacyRememberedPassword();

    const enabled = rememberValue === 'true';
    const accountTypeHint = normalizeAccountType(storedAccountTypeHint);

    if (storedAccountTypeHint && !accountTypeHint) {
      SecureStore.deleteItemAsync(REMEMBERED_ACCOUNT_TYPE_KEY).catch(() => {});
    }

    if (!enabled || !email) {
      return {
        enabled: false,
        email: '',
        password: '',
        accountTypeHint: null,
      };
    }

    return {
      enabled: true,
      email,
      password: '',
      accountTypeHint,
    };
  } catch {
    return {
      enabled: false,
      email: '',
      password: '',
      accountTypeHint: null,
    };
  }
}

export async function clearRememberedCredentials() {
  await Promise.all([
    SecureStore.deleteItemAsync(REMEMBER_ME_KEY),
    SecureStore.deleteItemAsync(REMEMBERED_EMAIL_KEY),
    SecureStore.deleteItemAsync(REMEMBERED_PASSWORD_KEY),
    SecureStore.deleteItemAsync(REMEMBERED_ACCOUNT_TYPE_KEY),
  ]);
}

export async function clearRememberedCredentialsForEmail(email) {
  const normalizedEmail = String(email || '').trim().toLowerCase();

  if (!normalizedEmail) return false;

  const remembered = await getRememberedCredentials();

  if (remembered.enabled && remembered.email.trim().toLowerCase() === normalizedEmail) {
    await clearRememberedCredentials();
    return true;
  }

  return false;
}
