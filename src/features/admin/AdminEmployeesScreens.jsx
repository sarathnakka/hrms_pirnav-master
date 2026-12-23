import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ROUTES } from '../../app/navigation/routeNames';
import { colors, radii, spacing } from '../../theme';
import { useAuth } from '../auth/AuthContext';
import { getAdminEmployeeDetails, getAdminEmployees } from './adminEmployeesApi';
import { ADMIN_EMPLOYEES_MODULE, filterAdminEmployees, normalizeAdminEmployeeDetails, normalizeAdminEmployeesResponse, paginateAdminCollection } from './adminEmployeesModel';
import { AdminBadge, AdminHeader, AdminMessage, AdminModuleGuard, adminPhase3Styles as shared, displayValue, getStatusTone } from './AdminPhase3Components';
import { AdminFilterChips, AdminPagination, AdminSearchField } from './AdminUI';

export function AdminEmployeesScreen({ navigation }) {
  const { token, user } = useAuth();
  const [state, setState] = useState({ employees: [], loading: true, refreshing: false, error: '' });
  const [filters, setFilters] = useState({ search: '', status: 'All', department: '', role: '' });
  const [page, setPage] = useState(1);
  const requestRef = useRef(0);
  const controllerRef = useRef(null);
  const identity = `${user?.id ?? user?.Id ?? ''}:${token || ''}`;

  const load = useCallback(async (refreshing = false) => {
    const requestId = ++requestRef.current;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState((current) => ({ ...current, loading: !refreshing, refreshing, error: '' }));
    try {
      const response = await getAdminEmployees(token, { signal: controller.signal });
      if (requestRef.current !== requestId) return;
      const normalized = normalizeAdminEmployeesResponse(response);
      if (!normalized.valid) throw new Error('The employee directory response is unavailable.');
      setState({ employees: normalized.employees, loading: false, refreshing: false, error: '' });
    } catch (error) {
      if (requestRef.current !== requestId) return;
      setState((current) => ({ ...current, loading: false, refreshing: false, error: error?.status === 403 ? 'You do not have permission to view Employees.' : error.message }));
    }
  }, [token]);

  useEffect(() => {
    setState({ employees: [], loading: true, refreshing: false, error: '' });
    setPage(1);
    load();
    return () => { requestRef.current += 1; controllerRef.current?.abort(); };
  }, [identity, load]);

  const filtered = useMemo(() => filterAdminEmployees(state.employees, filters), [filters, state.employees]);
  const paged = useMemo(() => paginateAdminCollection(filtered, page), [filtered, page]);
  useEffect(() => setPage(1), [filters]);

  return (
    <AdminModuleGuard moduleName={ADMIN_EMPLOYEES_MODULE}>
      <SafeAreaView style={shared.safeArea} edges={['top', 'bottom']}>
        <AdminHeader navigation={navigation} title="Employees" subtitle="Organization employee directory" />
        <FlatList
          data={paged.items}
          keyExtractor={(item) => item.employeeId}
          contentContainerStyle={shared.content}
          refreshControl={<RefreshControl refreshing={state.refreshing} onRefresh={() => load(true)} colors={[colors.primary]} />}
          ListHeaderComponent={(
            <View style={styles.filters}>
              <AdminSearchField value={filters.search} onChangeText={(search) => setFilters((current) => ({ ...current, search }))} placeholder="Search name, ID or email" />
              <AdminFilterChips options={['All', 'Active', 'Inactive']} value={filters.status} onChange={(status) => setFilters((current) => ({ ...current, status }))} accessibilityLabel="Employee status" />
              <TextInput style={shared.input} value={filters.department} onChangeText={(department) => setFilters((current) => ({ ...current, department }))} placeholder="Filter by exact department" placeholderTextColor={colors.textMuted} />
              <TextInput style={shared.input} value={filters.role} onChangeText={(role) => setFilters((current) => ({ ...current, role }))} placeholder="Filter by exact role" placeholderTextColor={colors.textMuted} />
            </View>
          )}
          renderItem={({ item }) => (
            <TouchableOpacity style={shared.card} onPress={() => navigation.navigate(ROUTES.ADMIN_EMPLOYEE_DETAILS, { employeeId: item.employeeId })} accessibilityRole="button">
              <View style={shared.cardRow}>
                <View style={styles.avatar}><Text style={styles.avatarText}>{item.fullName.charAt(0).toUpperCase()}</Text></View>
                <View style={styles.employeeCopy}>
                  <Text style={shared.cardTitle} numberOfLines={1}>{item.fullName}</Text>
                  <Text style={shared.cardMeta}>{item.employeeId}{item.email ? ` · ${item.email}` : ''}</Text>
                </View>
                <AdminBadge label={item.status} tone={getStatusTone(item.status)} />
              </View>
              <Text style={shared.cardMeta}>{[item.designation, item.department, item.role].filter(Boolean).join(' · ') || 'Work information unavailable'}</Text>
            </TouchableOpacity>
          )}
          ListEmptyComponent={state.loading ? <AdminMessage loading title="Loading employees..." /> : <AdminMessage icon={state.error ? 'alert-circle-outline' : 'people-outline'} title={state.error ? 'Unable to load employees' : 'No employees found'} message={state.error || 'No employees match the current filters.'} onRetry={state.error ? load : undefined} />}
          ListFooterComponent={filtered.length ? <AdminPagination page={paged.currentPage} totalPages={paged.totalPages} onChange={setPage} /> : null}
        />
      </SafeAreaView>
    </AdminModuleGuard>
  );
}

export function AdminEmployeeDetailsScreen({ navigation, route }) {
  const { token } = useAuth();
  const employeeId = String(route?.params?.employeeId || '').trim();
  const [state, setState] = useState({ details: null, loading: true, error: '' });
  const requestRef = useRef(0);
  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    setState({ details: null, loading: true, error: '' });
    if (!employeeId) return setState({ details: null, loading: false, error: 'Employee identifier is missing.' });
    try {
      const response = await getAdminEmployeeDetails(token, employeeId);
      if (requestRef.current !== requestId) return;
      const normalized = normalizeAdminEmployeeDetails(response);
      if (!normalized.valid || normalized.details.employeeId !== employeeId) throw new Error('Employee details are unavailable.');
      setState({ details: normalized.details, loading: false, error: '' });
    } catch (error) {
      if (requestRef.current === requestId) setState({ details: null, loading: false, error: error?.status === 403 ? 'You do not have permission to view this employee.' : error.message });
    }
  }, [employeeId, token]);
  useEffect(() => { load(); return () => { requestRef.current += 1; }; }, [load]);
  const details = state.details;
  const fields = details ? [
    ['Employee ID', details.employeeId], ['Email', details.email], ['Phone', details.phone],
    ['Department', details.department], ['Designation', details.designation], ['Role', details.role],
    ['Reporting manager', details.reportingManager], ['Employment status', details.status],
    ['Employment type', details.employmentType], ['Joining date', details.joiningDate],
    ['Team', details.team], ['Shift', details.shift],
  ] : [];
  return (
    <AdminModuleGuard moduleName={ADMIN_EMPLOYEES_MODULE}>
      <SafeAreaView style={shared.safeArea} edges={['top', 'bottom']}>
        <AdminHeader navigation={navigation} title="Employee details" subtitle={employeeId || 'Employee'} />
        <FlatList data={fields} keyExtractor={([label]) => label} contentContainerStyle={shared.content} ListHeaderComponent={details ? <View style={styles.profileSummary}><View style={styles.profileAvatar}><Text style={styles.profileAvatarText}>{details.fullName.charAt(0).toUpperCase()}</Text></View><View style={styles.employeeCopy}><Text style={shared.sectionTitle} numberOfLines={2}>{details.fullName}</Text><Text style={shared.cardMeta}>{details.employeeId}</Text></View><AdminBadge label={details.status} tone={getStatusTone(details.status)} /></View> : null} renderItem={({ item: [label, value] }) => <View style={styles.detailRow}><Text style={shared.label}>{label}</Text><Text style={styles.detailValue}>{displayValue(value)}</Text></View>} ListEmptyComponent={state.loading ? <AdminMessage loading title="Loading employee..." /> : <AdminMessage icon="alert-circle-outline" title="Employee unavailable" message={state.error} onRetry={load} />} />
      </SafeAreaView>
    </AdminModuleGuard>
  );
}

const styles = StyleSheet.create({
  filters: { gap: spacing.md },
  avatar: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primaryTint },
  avatarText: { color: colors.primary, fontWeight: '800' },
  employeeCopy: { flex: 1, minWidth: 0 },
  profileSummary: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.xl, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  profileAvatar: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primaryTint },
  profileAvatarText: { color: colors.primary, fontSize: 18, fontWeight: '800' },
  detailRow: { paddingHorizontal: spacing.xl, paddingVertical: spacing.lg, borderRadius: 8, borderWidth: 1, borderColor: colors.borderSoft, backgroundColor: colors.surface },
  detailValue: { marginTop: spacing.xs, color: colors.textPrimary, fontSize: 13, lineHeight: 19 },
});
