import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { useAuth } from '../auth/AuthContext';
import { ACCOUNT_TYPES } from '../auth/accountTypes';
import { getAdminAllowedModules } from './adminPermissionApi';
import {
  createDeniedAdminPermissionState,
  getViewableAdminModules,
  hasAdminModuleAction,
  normalizeAdminPermissionResponse,
} from './adminPermissionModel';

const AdminPermissionContext = createContext(null);

export function AdminPermissionProvider({ children }) {
  const { accountType, token, user } = useAuth();
  const [state, setState] = useState(createDeniedAdminPermissionState);
  const requestIdRef = useRef(0);

  const clearPermissions = useCallback(() => {
    requestIdRef.current += 1;
    setState(createDeniedAdminPermissionState());
  }, []);

  const refreshPermissions = useCallback(async () => {
    if (accountType !== ACCOUNT_TYPES.ADMIN || !token) {
      clearPermissions();
      return false;
    }

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setState({ modules: [], isLoading: true, error: '' });

    try {
      const response = await getAdminAllowedModules(token);
      if (requestIdRef.current !== requestId) return false;

      const snapshot = normalizeAdminPermissionResponse(response);
      const expectedAdminId = String(user?.id ?? user?.Id ?? '').trim();
      if (!snapshot.valid || !snapshot.adminId || snapshot.adminId !== expectedAdminId) {
        setState({
          modules: [],
          isLoading: false,
          error: 'Admin permissions could not be verified.',
        });
        return false;
      }

      setState({ modules: snapshot.modules, isLoading: false, error: '' });
      return true;
    } catch (error) {
      if (requestIdRef.current !== requestId) return false;
      setState({
        modules: [],
        isLoading: false,
        error: error?.message || 'Unable to load Admin permissions.',
      });
      return false;
    }
  }, [accountType, clearPermissions, token, user?.Id, user?.id]);

  useEffect(() => {
    if (accountType === ACCOUNT_TYPES.ADMIN && token) {
      refreshPermissions();
    } else {
      clearPermissions();
    }
  }, [accountType, clearPermissions, refreshPermissions, token]);

  const value = useMemo(() => ({
    ...state,
    viewableModules: getViewableAdminModules(state.modules),
    canView: (moduleName) => hasAdminModuleAction(state.modules, moduleName, 'view'),
    canAdd: (moduleName) => hasAdminModuleAction(state.modules, moduleName, 'add'),
    canEdit: (moduleName) => hasAdminModuleAction(state.modules, moduleName, 'edit'),
    canDelete: (moduleName) => hasAdminModuleAction(state.modules, moduleName, 'delete'),
    refreshPermissions,
    clearPermissions,
  }), [clearPermissions, refreshPermissions, state]);

  return (
    <AdminPermissionContext.Provider value={value}>
      {children}
    </AdminPermissionContext.Provider>
  );
}

export function useAdminPermissions() {
  const context = useContext(AdminPermissionContext);
  if (!context) {
    throw new Error('useAdminPermissions must be used inside AdminPermissionProvider.');
  }
  return context;
}
