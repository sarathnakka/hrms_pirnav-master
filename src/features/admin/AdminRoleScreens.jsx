import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ROUTES } from '../../app/navigation/routeNames';
import {
  colors,
  fontSizes,
  fontWeights,
  radii,
  shadows,
  sizes,
  spacing,
} from '../../theme';
import { useAuth } from '../auth/AuthContext';
import {
  createAdminRole,
  getAdminRoles,
  getEmployeesByRole,
  getRolePermissions,
  getUserPermissions,
  saveRolePermissions,
  saveUserPermissions,
} from './adminRoleApi';
import {
  ADMIN_MODULE_NAMES,
  PERMISSION_ACTIONS,
  applyAdminCeiling,
  arePermissionSetsEqual,
  buildRolePermissionPayload,
  buildUserPermissionPayload,
  calculateEffectivePermissions,
  groupPermissionRows,
  normalizeAdminCeiling,
  normalizePermissionResponse,
  normalizeRoleEmployeesResponse,
  normalizeRolesResponse,
  updatePermissionAction,
  validateRoleName,
} from './adminRoleModel';
import { useAdminPermissions } from './AdminPermissionContext';
import {
  AdminPagination,
  AdminScreenHeader,
  AdminSearchField,
  AdminStatePanel,
} from './AdminUI';

const PAGE_SIZE = 10;

function errorMessage(error, fallback) {
  if (error?.code === 'NETWORK_ERROR') {
    return 'You appear to be offline. Check your connection and try again.';
  }
  return error?.message || fallback;
}

function ScreenHeader({ title, subtitle, navigation }) {
  return <AdminScreenHeader title={title} subtitle={subtitle} navigation={navigation} />;
}

function StatusPanel({ icon, title, message, actionLabel, onAction, tone = 'neutral' }) {
  return <AdminStatePanel icon={icon} title={title} message={message} actionLabel={actionLabel} onAction={onAction} tone={tone} />;
}

function PermissionDenied({ navigation, loading, error, retry }) {
  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <ScreenHeader title="Access unavailable" navigation={navigation} />
      <View style={styles.centeredContent}>
        {loading ? (
          <ActivityIndicator size="large" color={colors.primary} />
        ) : (
          <StatusPanel
            tone="error"
            icon="lock-closed-outline"
            title="Permission required"
            message={error || 'Your Admin account is not allowed to open this module.'}
            actionLabel={error ? 'Retry permissions' : undefined}
            onAction={error ? retry : undefined}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

function SearchField({ value, onChangeText, placeholder }) {
  return <AdminSearchField value={value} onChangeText={onChangeText} placeholder={placeholder} />;
}

function Pagination({ page, totalPages, onChange }) {
  return <AdminPagination page={page} totalPages={totalPages} onChange={onChange} />;
}

function CreateRoleModal({ visible, saving, onClose, onSubmit }) {
  const [name, setName] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (visible) {
      setName('');
      setIsActive(true);
      setError('');
    }
  }, [visible]);

  const dirty = Boolean(name.trim()) || !isActive;
  const close = () => {
    if (saving) return;
    if (!dirty) {
      onClose();
      return;
    }
    Alert.alert('Discard new role?', 'Your unsaved role will be discarded.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: onClose },
    ]);
  };

  const submit = async () => {
    const validation = validateRoleName(name);
    if (!validation.valid) {
      setError(validation.error);
      return;
    }
    setError('');
    await onSubmit({ Name: validation.value, IsActive: isActive });
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <View style={styles.modalOverlay}>
        <KeyboardAvoidingView style={styles.modalCard} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalHeader}>
            <View style={styles.modalTitleRow}>
              <View style={styles.modalIcon}>
                <Ionicons name="shield-outline" size={20} color={colors.primary} />
              </View>
              <View style={styles.headerCopy}>
                <Text style={styles.modalTitle}>Create role</Text>
                <Text style={styles.modalSubtitle}>Add an organization role.</Text>
              </View>
            </View>
            <TouchableOpacity style={styles.iconButton} onPress={close} accessibilityLabel="Close">
              <Ionicons name="close" size={21} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <Text style={styles.fieldLabel}>Role name</Text>
          <TextInput
            style={[styles.textField, error && styles.textFieldError]}
            value={name}
            onChangeText={(value) => { setName(value); if (error) setError(''); }}
            placeholder="Enter role name"
            placeholderTextColor={colors.placeholder}
            maxLength={80}
            autoCapitalize="words"
          />
          {error ? <Text style={styles.fieldError}>{error}</Text> : null}

          <View style={styles.toggleRow}>
            <View style={styles.toggleCopy}>
              <Text style={styles.toggleTitle}>Active role</Text>
              <Text style={styles.toggleDescription}>Available for employee assignment.</Text>
            </View>
            <Switch
              value={isActive}
              onValueChange={setIsActive}
              accessibilityLabel="Active role"
              accessibilityState={{ checked: isActive }}
              trackColor={{ false: colors.disabled, true: colors.primaryLight }}
              thumbColor={isActive ? colors.primary : colors.surface}
            />
          </View>

          <View style={styles.modalActions}>
            <TouchableOpacity style={styles.cancelButton} onPress={close} disabled={saving}>
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.primaryButton, saving && styles.disabledButton]}
              onPress={submit}
              disabled={saving}
            >
              {saving ? <ActivityIndicator color={colors.white} /> : <Text style={styles.primaryButtonText}>Create role</Text>}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

export function AdminRolesScreen({ navigation, route }) {
  const permissionMode = route.name === ROUTES.ADMIN_PERMISSION_ROLES;
  const requiredModule = permissionMode
    ? ADMIN_MODULE_NAMES.SCREEN_PERMISSIONS
    : ADMIN_MODULE_NAMES.ROLES;
  const { token } = useAuth();
  const permissions = useAdminPermissions();
  const allowed = permissions.canView(requiredModule);
  const canCreate = !permissionMode && permissions.canAdd(ADMIN_MODULE_NAMES.ROLES);
  const canManagePermissions = permissions.canView(ADMIN_MODULE_NAMES.SCREEN_PERMISSIONS);
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [createVisible, setCreateVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const mountedRef = useRef(true);
  const requestRef = useRef(0);
  const loadLockRef = useRef(false);
  const mutationLockRef = useRef(false);

  const loadRoles = useCallback(async ({ refresh = false } = {}) => {
    if (!token || !allowed || loadLockRef.current) return false;
    loadLockRef.current = true;
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    if (refresh) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      const response = await getAdminRoles(token);
      const result = normalizeRolesResponse(response);
      if (!result.valid) throw new Error('The server returned an unavailable roles response.');
      if (mountedRef.current && requestRef.current === requestId) setRoles(result.roles);
      return true;
    } catch (loadError) {
      if (mountedRef.current && requestRef.current === requestId) {
        setError(errorMessage(loadError, 'Unable to load roles.'));
      }
      return false;
    } finally {
      if (mountedRef.current && requestRef.current === requestId) {
        setLoading(false);
        setRefreshing(false);
      }
      loadLockRef.current = false;
    }
  }, [allowed, token]);

  useEffect(() => {
    mountedRef.current = true;
    requestRef.current += 1;
    setRoles([]);
    setError('');
    setLoading(Boolean(allowed));
    if (allowed) loadRoles();
    return () => {
      mountedRef.current = false;
      requestRef.current += 1;
      loadLockRef.current = false;
    };
  }, [allowed, loadRoles, token]);

  useEffect(() => setPage(1), [query]);

  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    if (!search) return roles;
    return roles.filter((role) => role.roleName.toLowerCase().includes(search));
  }, [query, roles]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visibleRoles = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const submitRole = async (payload) => {
    if (mutationLockRef.current) return;
    mutationLockRef.current = true;
    setSaving(true);
    try {
      await createAdminRole(token, payload);
      if (!mountedRef.current) return;
      setCreateVisible(false);
      await loadRoles();
    } catch (saveError) {
      if (mountedRef.current) {
        Alert.alert('Unable to create role', errorMessage(saveError, 'Please try again.'));
      }
    } finally {
      mutationLockRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  };

  if (!allowed) {
    return (
      <PermissionDenied
        navigation={navigation}
        loading={permissions.isLoading}
        error={permissions.error}
        retry={permissions.refreshPermissions}
      />
    );
  }

  const openRolePermissions = (role) => navigation.navigate(ROUTES.ADMIN_ROLE_PERMISSIONS, {
    roleId: role.roleId,
    roleName: role.roleName,
  });
  const openRoleEmployees = (role) => navigation.navigate(ROUTES.ADMIN_ROLE_EMPLOYEES, {
    roleId: role.roleId,
    roleName: role.roleName,
  });

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <ScreenHeader
        navigation={navigation}
        title={permissionMode ? 'Permission management' : 'Roles'}
        subtitle={permissionMode ? 'Select a role to manage access.' : 'Organization roles and assignments.'}
      />
      <FlatList
        data={visibleRoles}
        keyExtractor={(item) => String(item.roleId)}
        contentContainerStyle={styles.listContent}
        refreshControl={(
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadRoles({ refresh: true })}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        )}
        ListHeaderComponent={(
          <View style={styles.listHeader}>
            {canCreate ? (
              <TouchableOpacity style={styles.addRoleButton} onPress={() => setCreateVisible(true)}>
                <Ionicons name="add" size={19} color={colors.white} />
                <Text style={styles.primaryButtonText}>Create role</Text>
              </TouchableOpacity>
            ) : null}
            <SearchField value={query} onChangeText={setQuery} placeholder="Search roles" />
            <View style={styles.infoStrip}>
              <Ionicons name="information-circle-outline" size={18} color={colors.primary} />
              <Text style={styles.infoText}>
                System ownership is not exposed by the current API, so role editing and deletion are unavailable here.
              </Text>
            </View>
          </View>
        )}
        ListEmptyComponent={loading ? (
          <View style={styles.loadingBlock}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.loadingText}>Loading roles...</Text>
          </View>
        ) : error ? (
          <StatusPanel tone="error" icon="alert-circle-outline" title="Unable to load roles" message={error} actionLabel="Retry" onAction={loadRoles} />
        ) : (
          <StatusPanel icon="shield-outline" title={query ? 'No roles match your search' : 'No roles available'} message={query ? 'Try a different role name.' : 'No roles were returned for this organization.'} />
        )}
        renderItem={({ item }) => (
          <View style={styles.roleCard}>
            <View style={styles.roleTopRow}>
              <View style={styles.roleIcon}>
                <Ionicons name="shield-checkmark-outline" size={21} color={colors.primary} />
              </View>
              <View style={styles.roleCopy}>
                <Text style={styles.roleName} numberOfLines={2}>{item.roleName}</Text>
                <Text style={styles.roleMeta}>{item.usersCount} {item.usersCount === 1 ? 'employee' : 'employees'}</Text>
              </View>
              <View style={[styles.statusBadge, item.isActive ? styles.activeBadge : styles.inactiveBadge]}>
                <Text style={[styles.statusBadgeText, item.isActive ? styles.activeBadgeText : styles.inactiveBadgeText]}>
                  {item.isActive ? 'Active' : 'Inactive'}
                </Text>
              </View>
            </View>
            {canManagePermissions ? (
              <View style={styles.roleActions}>
                <TouchableOpacity style={styles.outlineAction} onPress={() => openRolePermissions(item)}>
                  <Ionicons name="options-outline" size={17} color={colors.primary} />
                  <Text style={styles.outlineActionText}>Permissions</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.outlineAction} onPress={() => openRoleEmployees(item)}>
                  <Ionicons name="people-outline" size={17} color={colors.primary} />
                  <Text style={styles.outlineActionText}>Employees</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        )}
        ListFooterComponent={<Pagination page={page} totalPages={totalPages} onChange={setPage} />}
      />
      <CreateRoleModal
        visible={createVisible}
        saving={saving}
        onClose={() => setCreateVisible(false)}
        onSubmit={submitRole}
      />
    </SafeAreaView>
  );
}

function PermissionRows({ permissions, adminModules, editable, roleLimit, onChange }) {
  const [expandedGroups, setExpandedGroups] = useState(() => new Set());
  const adminById = useMemo(
    () => new Map(normalizeAdminCeiling(adminModules).map((item) => [item.moduleId, item])),
    [adminModules]
  );
  const roleById = useMemo(
    () => new Map((roleLimit || []).map((item) => [String(item.moduleId), item])),
    [roleLimit]
  );
  const groups = useMemo(() => groupPermissionRows(permissions), [permissions]);

  useEffect(() => {
    setExpandedGroups((current) => {
      if (current.size || !groups.length) return current;
      return new Set([groups[0].label]);
    });
  }, [groups]);

  const toggleGroup = (label) => {
    setExpandedGroups((current) => {
      const next = new Set(current);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  };

  return groups.map((group) => {
    const expanded = expandedGroups.has(group.label);
    return (
    <View key={group.label} style={styles.permissionGroup}>
      <TouchableOpacity
        style={styles.permissionGroupHeader}
        onPress={() => toggleGroup(group.label)}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
      >
        <View style={styles.permissionGroupIcon}>
          <Ionicons name="layers-outline" size={18} color={colors.primary} />
        </View>
        <Text style={styles.permissionGroupTitle}>{group.label}</Text>
        <Text style={styles.permissionGroupCount}>{group.items.length}</Text>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
      </TouchableOpacity>
      {expanded ? group.items.map((permission) => {
        const moduleId = String(permission.moduleId);
        const admin = adminById.get(moduleId);
        const role = roleById.get(moduleId);
        return (
          <View key={moduleId} style={styles.permissionCard}>
            <View style={styles.permissionHeading}>
              <Text style={styles.permissionName} numberOfLines={2}>{permission.moduleName}</Text>
              {!permission.canAccess ? <Text style={styles.restrictedText}>No access</Text> : null}
            </View>
            {PERMISSION_ACTIONS.map(({ key, label }) => {
              const withinAdmin = admin?.canAccess === true && admin?.[key] === true;
              const withinRole = !roleLimit || role?.[key] === true;
              const enabled = editable && withinAdmin && withinRole;
              const individualState = roleLimit && withinAdmin && withinRole
                ? (permission[key] ? 'Granted by role' : 'Restricted for employee')
                : '';
              return (
                <View key={key} style={styles.permissionActionRow}>
                  <View style={styles.permissionActionCopy}>
                    <Text style={[styles.permissionActionLabel, !enabled && styles.mutedText]}>{label}</Text>
                    {!withinAdmin ? <Text style={styles.permissionLimit}>Not granted to this Admin</Text> : null}
                    {withinAdmin && !withinRole ? <Text style={styles.permissionLimit}>Not granted by role</Text> : null}
                    {individualState ? (
                      <Text style={permission[key] ? styles.permissionSource : styles.permissionRestriction}>
                        {individualState}
                      </Text>
                    ) : null}
                  </View>
                  <Switch
                    value={permission[key] === true}
                    disabled={!enabled}
                    onValueChange={(value) => onChange(moduleId, key, value)}
                    accessibilityLabel={`${permission.moduleName}: ${label}`}
                    accessibilityState={{ disabled: !enabled, checked: permission[key] === true }}
                    trackColor={{ false: colors.disabled, true: colors.primaryLight }}
                    thumbColor={permission[key] ? colors.primary : colors.surface}
                  />
                </View>
              );
            })}
          </View>
        );
      }) : null}
    </View>
  );
  });
}

function useUnsavedGuard(navigation, dirty) {
  useEffect(() => navigation.addListener('beforeRemove', (event) => {
    if (!dirty) return;
    event.preventDefault();
    Alert.alert('Discard changes?', 'Your permission changes have not been saved.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => navigation.dispatch(event.data.action) },
    ]);
  }), [dirty, navigation]);
}

export function AdminRolePermissionsScreen({ navigation, route }) {
  const roleName = String(route.params?.roleName || '').trim();
  const { token } = useAuth();
  const admin = useAdminPermissions();
  const allowed = admin.canView(ADMIN_MODULE_NAMES.SCREEN_PERMISSIONS);
  const editable = admin.canEdit(ADMIN_MODULE_NAMES.SCREEN_PERMISSIONS);
  const [permissions, setPermissions] = useState([]);
  const [original, setOriginal] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const mountedRef = useRef(true);
  const requestRef = useRef(0);
  const mutationRef = useRef(false);
  const dirty = !arePermissionSetsEqual(permissions, original);
  useUnsavedGuard(navigation, dirty && !saving);

  const load = useCallback(async () => {
    if (!allowed || !token || !roleName) return false;
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    setLoading(true);
    setError('');
    try {
      const response = await getRolePermissions(token, roleName);
      const result = normalizePermissionResponse(response);
      if (!result.valid) throw new Error('The server returned an unavailable permission response.');
      const capped = applyAdminCeiling(result.permissions, admin.modules);
      if (mountedRef.current && requestRef.current === requestId) {
        setPermissions(capped);
        setOriginal(capped);
      }
      return true;
    } catch (loadError) {
      if (mountedRef.current && requestRef.current === requestId) {
        setError(errorMessage(loadError, 'Unable to load role permissions.'));
      }
      return false;
    } finally {
      if (mountedRef.current && requestRef.current === requestId) setLoading(false);
    }
  }, [admin.modules, allowed, roleName, token]);

  useEffect(() => {
    mountedRef.current = true;
    requestRef.current += 1;
    setPermissions([]);
    setOriginal([]);
    setError('');
    setLoading(Boolean(allowed));
    if (allowed && roleName) load();
    if (allowed && !roleName) {
      setLoading(false);
      setError('A valid role is required to load permissions.');
    }
    return () => { mountedRef.current = false; requestRef.current += 1; };
  }, [allowed, load, roleName, token]);

  const save = async () => {
    if (!dirty || !editable || mutationRef.current) return;
    mutationRef.current = true;
    setSaving(true);
    try {
      await saveRolePermissions(token, buildRolePermissionPayload(roleName, permissions, admin.modules));
      if (!mountedRef.current) return;
      await load();
    } catch (saveError) {
      if (mountedRef.current) Alert.alert('Unable to save permissions', errorMessage(saveError, 'Please try again.'));
    } finally {
      mutationRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  };

  if (!allowed) {
    return <PermissionDenied navigation={navigation} loading={admin.isLoading} error={admin.error} retry={admin.refreshPermissions} />;
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <ScreenHeader title="Role permissions" subtitle={roleName} navigation={navigation} />
      <ScrollView contentContainerStyle={styles.editorContent} showsVerticalScrollIndicator={false}>
        {!editable ? (
          <View style={styles.infoStrip}>
            <Ionicons name="eye-outline" size={18} color={colors.primary} />
            <Text style={styles.infoText}>You have view-only access to role permissions.</Text>
          </View>
        ) : null}
        {loading ? (
          <View style={styles.loadingBlock}><ActivityIndicator color={colors.primary} /><Text style={styles.loadingText}>Loading permissions...</Text></View>
        ) : error ? (
          <StatusPanel tone="error" icon="alert-circle-outline" title="Unable to load permissions" message={error} actionLabel="Retry" onAction={load} />
        ) : permissions.length ? (
          <PermissionRows
            permissions={permissions}
            adminModules={admin.modules}
            editable={editable && !saving}
            onChange={(moduleId, action, value) => setPermissions((current) => updatePermissionAction(current, admin.modules, moduleId, action, value))}
          />
        ) : (
          <StatusPanel icon="options-outline" title="No permission modules" message="No modules are available within your Admin permission ceiling." />
        )}
      </ScrollView>
      {editable && !loading && !error && permissions.length ? (
        <View style={styles.saveBar}>
          {dirty ? <Text style={styles.unsavedText}>Unsaved changes</Text> : null}
          <TouchableOpacity
            style={[styles.cancelButton, (!dirty || saving) && styles.disabledButton]}
            disabled={!dirty || saving}
            onPress={() => setPermissions(original.map((permission) => ({ ...permission })))}
          >
            <Text style={styles.cancelButtonText}>Discard changes</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.primaryButton, (!dirty || saving) && styles.disabledButton]}
            disabled={!dirty || saving}
            onPress={save}
          >
            {saving ? <ActivityIndicator color={colors.white} /> : <Text style={styles.primaryButtonText}>Save permissions</Text>}
          </TouchableOpacity>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

export function AdminRoleEmployeesScreen({ navigation, route }) {
  const roleName = String(route.params?.roleName || '').trim();
  const { token } = useAuth();
  const admin = useAdminPermissions();
  const allowed = admin.canView(ADMIN_MODULE_NAMES.SCREEN_PERMISSIONS);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const mountedRef = useRef(true);
  const requestRef = useRef(0);
  const loadLockRef = useRef(false);

  const load = useCallback(async ({ refresh = false } = {}) => {
    if (!allowed || !token || !roleName || loadLockRef.current) return false;
    loadLockRef.current = true;
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    if (refresh) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      const response = await getEmployeesByRole(token, roleName);
      const result = normalizeRoleEmployeesResponse(response);
      if (!result.valid) throw new Error('The server returned an unavailable employee response.');
      if (mountedRef.current && requestRef.current === requestId) setEmployees(result.employees);
      return true;
    } catch (loadError) {
      if (mountedRef.current && requestRef.current === requestId) setError(errorMessage(loadError, 'Unable to load employees.'));
      return false;
    } finally {
      if (mountedRef.current && requestRef.current === requestId) {
        setLoading(false);
        setRefreshing(false);
      }
      loadLockRef.current = false;
    }
  }, [allowed, roleName, token]);

  useEffect(() => {
    mountedRef.current = true;
    requestRef.current += 1;
    setEmployees([]);
    setError('');
    setLoading(Boolean(allowed));
    if (allowed && roleName) load();
    if (allowed && !roleName) {
      setLoading(false);
      setError('A valid role is required to load employees.');
    }
    return () => { mountedRef.current = false; requestRef.current += 1; loadLockRef.current = false; };
  }, [allowed, load, roleName, token]);

  useEffect(() => setPage(1), [query]);
  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    if (!search) return employees;
    return employees.filter((employee) => (
      employee.employeeName.toLowerCase().includes(search) ||
      employee.employeeId.toLowerCase().includes(search)
    ));
  }, [employees, query]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visibleEmployees = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [page, totalPages]);

  if (!allowed) {
    return <PermissionDenied navigation={navigation} loading={admin.isLoading} error={admin.error} retry={admin.refreshPermissions} />;
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <ScreenHeader title="Role employees" subtitle={roleName} navigation={navigation} />
      <FlatList
        data={visibleEmployees}
        keyExtractor={(item) => item.employeeId}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load({ refresh: true })} colors={[colors.primary]} tintColor={colors.primary} />}
        ListHeaderComponent={<SearchField value={query} onChangeText={setQuery} placeholder="Search name or employee ID" />}
        ListEmptyComponent={loading ? (
          <View style={styles.loadingBlock}><ActivityIndicator color={colors.primary} /><Text style={styles.loadingText}>Loading employees...</Text></View>
        ) : error ? (
          <StatusPanel tone="error" icon="alert-circle-outline" title="Unable to load employees" message={error} actionLabel="Retry" onAction={load} />
        ) : (
          <StatusPanel icon="people-outline" title={query ? 'No employees match your search' : 'No employees in this role'} message={query ? 'Try a different name or employee ID.' : 'No employee assignments were returned for this role.'} />
        )}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.employeeCard}
            onPress={() => navigation.navigate(ROUTES.ADMIN_EMPLOYEE_PERMISSIONS, {
              employeeId: item.employeeId,
              employeeName: item.employeeName,
              roleName: item.roleName,
            })}
            accessibilityRole="button"
          >
            <View style={styles.employeeAvatar}>
              <Text style={styles.employeeAvatarText}>{item.employeeName.charAt(0).toUpperCase()}</Text>
            </View>
            <View style={styles.roleCopy}>
              <Text style={styles.roleName} numberOfLines={2}>{item.employeeName}</Text>
              <Text style={styles.roleMeta}>{item.employeeId} · {item.status || 'Status unavailable'}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </TouchableOpacity>
        )}
        ListFooterComponent={<Pagination page={page} totalPages={totalPages} onChange={setPage} />}
      />
    </SafeAreaView>
  );
}

export function AdminEmployeePermissionsScreen({ navigation, route }) {
  const employeeId = String(route.params?.employeeId || '').trim();
  const employeeName = String(route.params?.employeeName || '').trim();
  const roleName = String(route.params?.roleName || '').trim();
  const { token } = useAuth();
  const admin = useAdminPermissions();
  const allowed = admin.canView(ADMIN_MODULE_NAMES.SCREEN_PERMISSIONS);
  const editable = admin.canEdit(ADMIN_MODULE_NAMES.SCREEN_PERMISSIONS);
  const [rolePermissions, setRolePermissions] = useState([]);
  const [effective, setEffective] = useState([]);
  const [original, setOriginal] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const mountedRef = useRef(true);
  const requestRef = useRef(0);
  const mutationRef = useRef(false);
  const dirty = !arePermissionSetsEqual(effective, original);
  useUnsavedGuard(navigation, dirty && !saving);

  const load = useCallback(async () => {
    if (!allowed || !token || !employeeId || !roleName) return false;
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    setLoading(true);
    setError('');
    try {
      const [roleResponse, userResponse] = await Promise.all([
        getRolePermissions(token, roleName),
        getUserPermissions(token, employeeId),
      ]);
      const roleResult = normalizePermissionResponse(roleResponse);
      const userResult = normalizePermissionResponse(userResponse);
      if (!roleResult.valid || !userResult.valid) {
        throw new Error('The server returned an unavailable permission response.');
      }
      const cappedRole = applyAdminCeiling(roleResult.permissions, admin.modules);
      const nextEffective = calculateEffectivePermissions(admin.modules, cappedRole, userResult.permissions);
      if (mountedRef.current && requestRef.current === requestId) {
        setRolePermissions(cappedRole);
        setEffective(nextEffective);
        setOriginal(nextEffective);
      }
      return true;
    } catch (loadError) {
      if (mountedRef.current && requestRef.current === requestId) setError(errorMessage(loadError, 'Unable to load employee permissions.'));
      return false;
    } finally {
      if (mountedRef.current && requestRef.current === requestId) setLoading(false);
    }
  }, [admin.modules, allowed, employeeId, roleName, token]);

  useEffect(() => {
    mountedRef.current = true;
    requestRef.current += 1;
    setRolePermissions([]);
    setEffective([]);
    setOriginal([]);
    setError('');
    setLoading(Boolean(allowed));
    if (allowed && employeeId && roleName) load();
    if (allowed && (!employeeId || !roleName)) {
      setLoading(false);
      setError('A valid employee and role are required to load permissions.');
    }
    return () => { mountedRef.current = false; requestRef.current += 1; };
  }, [allowed, employeeId, load, roleName, token]);

  const save = async () => {
    if (!editable || !dirty || mutationRef.current) return;
    mutationRef.current = true;
    setSaving(true);
    try {
      const payload = buildUserPermissionPayload(employeeId, effective, rolePermissions, admin.modules);
      await saveUserPermissions(token, payload);
      if (!mountedRef.current) return;
      await load();
    } catch (saveError) {
      if (mountedRef.current) Alert.alert('Unable to save restrictions', errorMessage(saveError, 'Please try again.'));
    } finally {
      mutationRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  };

  if (!allowed) {
    return <PermissionDenied navigation={navigation} loading={admin.isLoading} error={admin.error} retry={admin.refreshPermissions} />;
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <ScreenHeader title="Employee restrictions" subtitle={`${employeeName || employeeId} · ${roleName}`} navigation={navigation} />
      <ScrollView contentContainerStyle={styles.editorContent} showsVerticalScrollIndicator={false}>
        <View style={styles.infoStrip}>
          <Ionicons name="shield-checkmark-outline" size={18} color={colors.primary} />
          <Text style={styles.infoText}>
            Employee access can only be restricted within the Admin and role permissions shown here.
          </Text>
        </View>
        {!editable ? (
          <View style={styles.infoStrip}>
            <Ionicons name="eye-outline" size={18} color={colors.primary} />
            <Text style={styles.infoText}>You have view-only access to employee restrictions.</Text>
          </View>
        ) : null}
        {loading ? (
          <View style={styles.loadingBlock}><ActivityIndicator color={colors.primary} /><Text style={styles.loadingText}>Loading employee permissions...</Text></View>
        ) : error ? (
          <StatusPanel tone="error" icon="alert-circle-outline" title="Unable to load permissions" message={error} actionLabel="Retry" onAction={load} />
        ) : effective.length ? (
          <PermissionRows
            permissions={effective}
            adminModules={admin.modules}
            roleLimit={rolePermissions}
            editable={editable && !saving}
            onChange={(moduleId, action, value) => setEffective((current) => (
              updatePermissionAction(current, rolePermissions, moduleId, action, value)
            ))}
          />
        ) : (
          <StatusPanel icon="person-outline" title="No permission modules" message="No effective modules are available for this employee." />
        )}
      </ScrollView>
      {editable && !loading && !error && effective.length ? (
        <View style={styles.saveBar}>
          {dirty ? <Text style={styles.unsavedText}>Unsaved changes</Text> : null}
          <TouchableOpacity
            style={[styles.cancelButton, (!dirty || saving) && styles.disabledButton]}
            disabled={!dirty || saving}
            onPress={() => setEffective(original.map((permission) => ({ ...permission })))}
          >
            <Text style={styles.cancelButtonText}>Discard changes</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.primaryButton, (!dirty || saving) && styles.disabledButton]} disabled={!dirty || saving} onPress={save}>
            {saving ? <ActivityIndicator color={colors.white} /> : <Text style={styles.primaryButtonText}>Save restrictions</Text>}
          </TouchableOpacity>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.navigation.screenBackground },
  header: { minHeight: sizes.headerHeight, flexDirection: 'row', alignItems: 'center', gap: spacing.lg, paddingHorizontal: spacing.screen, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surface },
  iconButton: { width: sizes.minTouchTarget, height: sizes.minTouchTarget, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryTintSoft, borderWidth: 1, borderColor: colors.border },
  headerCopy: { flex: 1, minWidth: 0 },
  headerTitle: { color: colors.textPrimary, fontSize: fontSizes.headerTitle, fontWeight: fontWeights.bold },
  headerSubtitle: { marginTop: spacing.xs, color: colors.textSecondary, fontSize: fontSizes.sm, lineHeight: 18 },
  centeredContent: { flex: 1, justifyContent: 'center', padding: spacing.screen },
  statusPanel: { alignItems: 'center', gap: spacing.md, padding: spacing.xxl, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  statusPanelError: { borderColor: colors.dangerBorder, backgroundColor: colors.dangerBackground },
  statusTitle: { color: colors.textPrimary, fontSize: fontSizes.base, fontWeight: fontWeights.bold, textAlign: 'center' },
  statusMessage: { color: colors.textSecondary, fontSize: fontSizes.sm, lineHeight: 19, textAlign: 'center' },
  secondaryButton: { minHeight: sizes.minTouchTarget, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.xl, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  secondaryButtonText: { color: colors.primary, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  listContent: { padding: spacing.screen, paddingBottom: spacing.xxxl * 3, gap: spacing.lg, flexGrow: 1 },
  listHeader: { gap: spacing.lg },
  searchField: { minHeight: sizes.inputHeightSmall, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, borderRadius: radii.md, borderWidth: 1, borderColor: colors.inputBorder, backgroundColor: colors.surface },
  searchInput: { flex: 1, minWidth: 0, color: colors.textPrimary, fontSize: fontSizes.body, paddingVertical: spacing.md },
  addRoleButton: { minHeight: sizes.buttonHeightSmall, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: radii.md, backgroundColor: colors.primary, ...shadows.primary },
  infoStrip: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, padding: spacing.lg, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.primaryTintSoft },
  infoText: { flex: 1, color: colors.textSecondary, fontSize: fontSizes.sm, lineHeight: 18 },
  loadingBlock: { alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingVertical: spacing.xxxl * 3 },
  loadingText: { color: colors.textSecondary, fontSize: fontSizes.sm },
  roleCard: { gap: spacing.lg, padding: spacing.xxl, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.subtle },
  roleTopRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  roleIcon: { width: 42, height: 42, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryTint },
  roleCopy: { flex: 1, minWidth: 0 },
  roleName: { color: colors.textPrimary, fontSize: fontSizes.base, fontWeight: fontWeights.bold },
  roleMeta: { marginTop: spacing.xs, color: colors.textSecondary, fontSize: fontSizes.sm },
  statusBadge: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radii.pill },
  activeBadge: { backgroundColor: colors.successBackground },
  inactiveBadge: { backgroundColor: colors.mutedBackground },
  statusBadgeText: { fontSize: fontSizes.xs, fontWeight: fontWeights.bold },
  activeBadgeText: { color: colors.success },
  inactiveBadgeText: { color: colors.textSecondary },
  roleActions: { flexDirection: 'row', gap: spacing.md, borderTopWidth: 1, borderTopColor: colors.borderSoft, paddingTop: spacing.lg },
  outlineAction: { flex: 1, minHeight: sizes.minTouchTarget, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.primaryTintSoft },
  outlineActionText: { color: colors.primary, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  pagination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xl, paddingVertical: spacing.lg },
  pageButton: { width: sizes.minTouchTarget, height: sizes.minTouchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  disabledButton: { opacity: 0.5 },
  pageText: { color: colors.textSecondary, fontSize: fontSizes.sm, fontWeight: fontWeights.semibold },
  modalOverlay: { flex: 1, justifyContent: 'center', padding: spacing.screen, backgroundColor: colors.overlay },
  modalCard: { gap: spacing.lg, padding: spacing.xxl, borderRadius: radii.lg, backgroundColor: colors.surface, ...shadows.modal },
  modalHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.lg },
  modalTitleRow: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  modalIcon: { width: 40, height: 40, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryTint },
  modalTitle: { color: colors.textPrimary, fontSize: fontSizes.headerTitle, fontWeight: fontWeights.bold },
  modalSubtitle: { marginTop: spacing.xs, color: colors.textSecondary, fontSize: fontSizes.sm },
  fieldLabel: { marginTop: spacing.sm, color: colors.textSecondary, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  textField: { minHeight: sizes.inputHeight, paddingHorizontal: spacing.lg, borderRadius: radii.md, borderWidth: 1, borderColor: colors.inputBorder, backgroundColor: colors.inputBackground, color: colors.textPrimary, fontSize: fontSizes.body },
  textFieldError: { borderColor: colors.error },
  fieldError: { color: colors.error, fontSize: fontSizes.sm },
  toggleRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: spacing.lg, padding: spacing.lg, borderRadius: radii.md, backgroundColor: colors.mutedBackground },
  toggleCopy: { flex: 1, minWidth: 0 },
  toggleTitle: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: fontWeights.bold },
  toggleDescription: { marginTop: spacing.xs, color: colors.textSecondary, fontSize: fontSizes.sm },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.md, marginTop: spacing.md },
  cancelButton: { minHeight: sizes.buttonHeightSmall, minWidth: 96, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  cancelButtonText: { color: colors.textSecondary, fontSize: fontSizes.body, fontWeight: fontWeights.bold },
  primaryButton: { minHeight: sizes.buttonHeightSmall, minWidth: 140, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl, borderRadius: radii.md, backgroundColor: colors.primary },
  primaryButtonText: { color: colors.white, fontSize: fontSizes.body, fontWeight: fontWeights.bold },
  editorContent: { padding: spacing.screen, paddingBottom: spacing.xxxl * 5, gap: spacing.lg },
  permissionGroup: { gap: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, overflow: 'hidden' },
  permissionGroupHeader: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, backgroundColor: colors.primaryTintSoft },
  permissionGroupIcon: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primaryTint },
  permissionGroupTitle: { flex: 1, minWidth: 0, color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: fontWeights.extraBold },
  permissionGroupCount: { color: colors.primary, fontSize: fontSizes.sm, fontWeight: fontWeights.extraBold },
  permissionCard: { borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, overflow: 'hidden', ...shadows.subtle },
  permissionHeading: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.lg, paddingHorizontal: spacing.xxl, paddingVertical: spacing.lg, borderBottomWidth: 1, borderBottomColor: colors.borderSoft, backgroundColor: colors.primaryTintSoft },
  permissionName: { flex: 1, minWidth: 0, color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: fontWeights.bold },
  restrictedText: { color: colors.textSecondary, fontSize: fontSizes.xs, fontWeight: fontWeights.bold },
  permissionActionRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: spacing.lg, paddingHorizontal: spacing.xxl, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSoft },
  permissionActionCopy: { flex: 1, minWidth: 0 },
  permissionActionLabel: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: fontWeights.semibold },
  permissionLimit: { marginTop: spacing.xs, color: colors.textMuted, fontSize: fontSizes.xs },
  mutedText: { color: colors.textMuted },
  permissionSource: { marginTop: spacing.xs, color: colors.success, fontSize: fontSizes.xs },
  permissionRestriction: { marginTop: spacing.xs, color: colors.warning, fontSize: fontSizes.xs },
  saveBar: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.md, padding: spacing.screen, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  unsavedText: { width: '100%', color: colors.warning, fontSize: fontSizes.sm, fontWeight: fontWeights.extraBold },
  employeeCard: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: spacing.lg, padding: spacing.xl, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.subtle },
  employeeAvatar: { width: 44, height: 44, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryTint },
  employeeAvatarText: { color: colors.primary, fontSize: fontSizes.base, fontWeight: fontWeights.extraBold },
});
