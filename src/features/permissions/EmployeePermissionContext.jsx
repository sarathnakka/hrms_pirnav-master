import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '../auth/AuthContext';
import { getEmployeeEffectivePermissions } from './employeePermissionApi';
import {
  createEmployeePermissionSessionKey,
  isCurrentEmployeePermissionRequest,
  shouldRefreshEmployeePermissions,
} from './employeePermissionLifecycle';
import {
  createDeniedEmployeePermissionState,
  hasEmployeeModuleAction,
  normalizeEmployeePermissionResponse,
} from './employeePermissionModel';

const EmployeePermissionContext = createContext(null);
export function EmployeePermissionProvider({ children }) {
  const { accountType, token } = useAuth();
  const [state, setState] = useState(createDeniedEmployeePermissionState);
  const requestIdRef = useRef(0);
  const controllerRef = useRef(null);
  const inFlightRef = useRef(null);
  const activeSessionKey = createEmployeePermissionSessionKey(accountType, token);
  const activeSessionKeyRef = useRef(activeSessionKey);
  activeSessionKeyRef.current = activeSessionKey;

  const clearPermissions = useCallback(() => {
    requestIdRef.current += 1;
    controllerRef.current?.abort();
    controllerRef.current = null;
    inFlightRef.current = null;
    setState(createDeniedEmployeePermissionState());
  }, []);

  const refreshPermissions = useCallback(async () => {
    const sessionKey = createEmployeePermissionSessionKey(accountType, token);
    if (!sessionKey) {
      clearPermissions();
      return false;
    }

    if (inFlightRef.current?.sessionKey === sessionKey) {
      return inFlightRef.current.promise;
    }

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({
      modules: [],
      isLoading: true,
      error: '',
      sessionKey,
      loadedAt: 0,
    });

    const promise = (async () => {
      try {
        const response = await getEmployeeEffectivePermissions(token, {
          signal: controller.signal,
        });
        const normalized = normalizeEmployeePermissionResponse(response);
        if (!normalized.valid) {
          throw new Error('Employee permissions could not be verified.');
        }

        if (!isCurrentEmployeePermissionRequest({
          requestId,
          currentRequestId: requestIdRef.current,
          sessionKey,
          currentSessionKey: activeSessionKeyRef.current,
          aborted: controller.signal.aborted,
        })) {
          return false;
        }

        setState({
          modules: normalized.modules,
          isLoading: false,
          error: '',
          sessionKey,
          loadedAt: Date.now(),
        });
        return true;
      } catch (error) {
        if (!isCurrentEmployeePermissionRequest({
          requestId,
          currentRequestId: requestIdRef.current,
          sessionKey,
          currentSessionKey: activeSessionKeyRef.current,
          aborted: controller.signal.aborted,
        })) {
          return false;
        }

        setState({
          modules: [],
          isLoading: false,
          error: error?.message || 'Unable to load Employee permissions.',
          sessionKey,
          loadedAt: 0,
        });
        return false;
      } finally {
        if (inFlightRef.current?.requestId === requestId) inFlightRef.current = null;
        if (controllerRef.current === controller) controllerRef.current = null;
      }
    })();

    inFlightRef.current = { requestId, sessionKey, promise };
    return promise;
  }, [accountType, clearPermissions, token]);

  useEffect(() => {
    clearPermissions();
    if (activeSessionKey) refreshPermissions();
    return () => {
      requestIdRef.current += 1;
      controllerRef.current?.abort();
      controllerRef.current = null;
      inFlightRef.current = null;
    };
  }, [activeSessionKey, clearPermissions, refreshPermissions]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (
        nextState === 'active' &&
        activeSessionKeyRef.current &&
        shouldRefreshEmployeePermissions(state.loadedAt)
      ) {
        refreshPermissions();
      }
    });
    return () => subscription.remove();
  }, [refreshPermissions, state.loadedAt]);

  const stateMatchesSession = Boolean(activeSessionKey && state.sessionKey === activeSessionKey);
  const modules = stateMatchesSession ? state.modules : [];
  const value = useMemo(() => ({
    modules,
    isLoading: stateMatchesSession ? state.isLoading : Boolean(activeSessionKey),
    error: stateMatchesSession ? state.error : '',
    canView: (moduleName) => hasEmployeeModuleAction(modules, moduleName, 'view'),
    canAdd: (moduleName) => hasEmployeeModuleAction(modules, moduleName, 'add'),
    canEdit: (moduleName) => hasEmployeeModuleAction(modules, moduleName, 'edit'),
    canDelete: (moduleName) => hasEmployeeModuleAction(modules, moduleName, 'delete'),
    refreshPermissions,
    clearPermissions,
  }), [activeSessionKey, modules, refreshPermissions, state.error, state.isLoading, stateMatchesSession]);

  return (
    <EmployeePermissionContext.Provider value={value}>
      {children}
    </EmployeePermissionContext.Provider>
  );
}

export function useEmployeePermissions() {
  const context = useContext(EmployeePermissionContext);
  if (!context) {
    throw new Error('useEmployeePermissions must be used inside EmployeePermissionProvider.');
  }
  return context;
}
