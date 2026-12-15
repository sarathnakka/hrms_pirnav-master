import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';

import {
  clearUserSession,
  getSessionExpiryTime,
  getUserSession,
  isSessionExpired,
  removeLegacyRememberedPassword,
  saveUserSession,
  updateStoredUser,
} from './authStorage';
import { ACCOUNT_TYPES, DEFAULT_ACCOUNT_TYPE } from './accountTypes';
import { isValidStoredSessionIdentity } from './sessionIdentity';
import { createSessionOperationGate } from './sessionOperationGate';
import { getMyEmployeeDetails } from '../employees/employeeProfileApi';
import { normalizeEmployeeProfile } from '../employees/employeeProfileMappers';
import { SHOULD_INITIALIZE_NATIVE_PUSH } from '../notifications/nativePushConfig';
import {
  clearSessionTimer,
  notifySessionExpired,
  registerSessionExpiryHandler,
  resetSessionExpiryGuard,
  startSessionTimer,
  unregisterSessionExpiryHandler,
} from './sessionManager';

const AuthContext = createContext(null);

async function unregisterPushDeviceForManualLogout(sessionToken, accountType) {
  if (
    !SHOULD_INITIALIZE_NATIVE_PUSH ||
    !sessionToken ||
    accountType !== ACCOUNT_TYPES.EMPLOYEE
  ) {
    return;
  }

  const { unregisterDeviceToken } = require('../notifications/pushNotificationService');
  await unregisterDeviceToken(sessionToken);
}

function text(value) {
  if (value === null || value === undefined) {
    return '';
  }

  return String(value).trim();
}

function buildEmployeeIdentity(currentUser = {}, profile = null) {
  const personal = profile?.personal || {};

  const firstName = text(personal.firstName) || text(currentUser.firstName);
  const middleName = text(personal.middleName) || text(currentUser.middleName);
  const lastName = text(personal.lastName) || text(currentUser.lastName);

  const profileFullName = [firstName, middleName, lastName]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  const existingFullName =
    text(currentUser.employeeName) ||
    text(currentUser.fullName) ||
    text(currentUser.name);

  const fullName = profileFullName || existingFullName;
  const employeeId =
    text(profile?.employeeId) ||
    text(personal.employeeId) ||
    text(currentUser.employeeId) ||
    text(currentUser.employee_Id);
  const email =
    text(personal.email) ||
    text(currentUser.email) ||
    text(currentUser.emailAddress);

  return {
    ...currentUser,
    ...(firstName ? { firstName } : {}),
    ...(middleName ? { middleName } : {}),
    ...(lastName ? { lastName } : {}),
    ...(fullName ? { fullName, employeeName: fullName } : {}),
    ...(employeeId ? { employeeId } : {}),
    ...(email ? { email } : {}),
  };
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [accountType, setAccountType] = useState(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const signingOutRef = useRef(false);
  const mountedRef = useRef(true);
  const sessionOperationsRef = useRef(createSessionOperationGate());

  useEffect(() => () => {
    mountedRef.current = false;
    sessionOperationsRef.current.begin();
  }, []);

  const enrichAuthenticatedUser = useCallback(async (accessToken, currentUser = {}) => {
    if (!accessToken) {
      return currentUser || {};
    }

    try {
      const response = await getMyEmployeeDetails(accessToken);
      const profile = normalizeEmployeeProfile(response);
      return buildEmployeeIdentity(currentUser || {}, profile);
    } catch {
      // Optional identity refresh must not block login or session restoration.
      return currentUser || {};
    }
  }, []);

  const signOut = useCallback(async ({ reason = 'manual', showMessage = false } = {}) => {
    if (signingOutRef.current) return;

    const operationId = sessionOperationsRef.current.begin();
    signingOutRef.current = true;
    clearSessionTimer();

    try {
      if (reason === 'manual') {
        try {
          const session = await getUserSession();
          await unregisterPushDeviceForManualLogout(session.token, session.accountType);
        } catch {
          // Device cleanup is best-effort and must never prevent local logout.
        }
      }

      await clearUserSession();
    } finally {
      if (mountedRef.current && sessionOperationsRef.current.isCurrent(operationId)) {
        setToken(null);
        setUser(null);
        setAccountType(null);
        setIsInitializing(false);
      }
      signingOutRef.current = false;
    }

    if (showMessage) {
      Alert.alert(
        'Session Expired',
        'Your session has expired. Please sign in again.'
      );
    }
  }, []);

  const restoreSession = useCallback(async ({ silentExpired = true } = {}) => {
    const operationId = sessionOperationsRef.current.begin();
    setIsInitializing(true);
    try {
      await removeLegacyRememberedPassword();
      const session = await getUserSession();
      if (!sessionOperationsRef.current.isCurrent(operationId)) return;
      if (
        !session.token ||
        isSessionExpired(session) ||
        !isValidStoredSessionIdentity(session.accountType, session.user, session.token)
      ) {
        await clearUserSession();
        if (!sessionOperationsRef.current.isCurrent(operationId)) return;
        clearSessionTimer();
        setToken(null);
        setUser(null);
        setAccountType(null);

        if (!silentExpired && session.token) {
          Alert.alert(
            'Session Expired',
            'Your session has expired. Please sign in again.'
          );
        }
        return;
      }

      setToken(session.token);
      setUser(session.user);
      setAccountType(session.accountType);
      startSessionTimer(session, getSessionExpiryTime);

      if (session.accountType !== ACCOUNT_TYPES.EMPLOYEE) {
        return;
      }

      enrichAuthenticatedUser(session.token, session.user)
        .then(async (enrichedUser) => {
          if (!mountedRef.current || !sessionOperationsRef.current.isCurrent(operationId)) return;
          await updateStoredUser(enrichedUser);
          if (!mountedRef.current || !sessionOperationsRef.current.isCurrent(operationId)) return;
          setUser(enrichedUser);
        })
        .catch(() => {});
    } finally {
      if (mountedRef.current && sessionOperationsRef.current.isCurrent(operationId)) {
        setIsInitializing(false);
      }
    }
  }, [enrichAuthenticatedUser]);

  useEffect(() => {
    restoreSession();
  }, [restoreSession]);

  const login = useCallback(async (
    accessToken,
    userData = {},
    nextAccountType = DEFAULT_ACCOUNT_TYPE
  ) => {
    if (!isValidStoredSessionIdentity(nextAccountType, userData, accessToken)) {
      throw new Error('The authenticated identity could not be verified.');
    }

    const operationId = sessionOperationsRef.current.begin();
    const session = await saveUserSession(accessToken, userData, nextAccountType);
    if (!mountedRef.current || !sessionOperationsRef.current.isCurrent(operationId)) return;
    resetSessionExpiryGuard();
    setToken(accessToken);
    setUser(userData);
    setAccountType(session.accountType);
    startSessionTimer(session, getSessionExpiryTime);

    if (session.accountType !== ACCOUNT_TYPES.EMPLOYEE) {
      return;
    }

    try {
      const enrichedUser = await enrichAuthenticatedUser(accessToken, userData);
      if (!mountedRef.current || !sessionOperationsRef.current.isCurrent(operationId)) return;
      await updateStoredUser(enrichedUser);
      if (mountedRef.current && sessionOperationsRef.current.isCurrent(operationId)) {
        setUser(enrichedUser);
      }
    } catch {
      // Keep the authenticated session active even if optional identity caching fails.
    }
  }, [enrichAuthenticatedUser]);

  const refreshUserIdentity = useCallback(async () => {
    if (!token || accountType !== ACCOUNT_TYPES.EMPLOYEE) {
      return user;
    }

    const operationId = sessionOperationsRef.current.current();
    try {
      const enrichedUser = await enrichAuthenticatedUser(token, user || {});
      if (!mountedRef.current || !sessionOperationsRef.current.isCurrent(operationId)) return user;
      await updateStoredUser(enrichedUser);
      if (mountedRef.current && sessionOperationsRef.current.isCurrent(operationId)) {
        setUser(enrichedUser);
      }
      return enrichedUser;
    } catch {
      return user;
    }
  }, [accountType, enrichAuthenticatedUser, token, user]);

  const logout = useCallback(
    async (options) => {
      resetSessionExpiryGuard();
      await signOut(options);
    },
    [signOut]
  );

  useEffect(() => {
    const handleExpiredSession = () => {
      signOut({ reason: 'expired', showMessage: true });
    };

    registerSessionExpiryHandler(handleExpiredSession);

    return () => {
      unregisterSessionExpiryHandler(handleExpiredSession);
      clearSessionTimer();
    };
  }, [signOut]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', async (nextState) => {
      if (nextState !== 'active' || !token) return;

      const session = await getUserSession();
      if (!session.token || isSessionExpired(session)) {
        notifySessionExpired('expired');
        return;
      }

      startSessionTimer(session, getSessionExpiryTime);
    });

    return () => subscription.remove();
  }, [signOut, token]);

  const value = useMemo(
    () => ({
      user,
      token,
      accountType,
      isAuthenticated: Boolean(token),
      isInitializing,
      login,
      logout,
      restoreSession,
      signOut,
      refreshUserIdentity,
    }),
    [user, token, accountType, isInitializing, login, logout, restoreSession, signOut, refreshUserIdentity]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return context;
}
