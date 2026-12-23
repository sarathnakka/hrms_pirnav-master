import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, spacing } from '../../theme';
import { useAuth } from '../auth/AuthContext';
import { getAdminAttendance } from './adminAttendanceApi';
import { ADMIN_ATTENDANCE_MODULE, ATTENDANCE_PAGE_SIZE, getLocalDateInput, normalizeAdminAttendanceResponse, summarizeAttendance } from './adminAttendanceModel';
import { AdminBadge, AdminHeader, AdminMessage, AdminModuleGuard, adminPhase3Styles as shared, displayValue, getStatusTone } from './AdminPhase3Components';
import { AdminDetailSheet, AdminFilterChips, AdminPagination, AdminSearchField } from './AdminUI';

export default function AdminAttendanceScreen({ navigation }) {
  const { token, user } = useAuth();
  const [date, setDate] = useState(getLocalDateInput);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('All');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  const [state, setState] = useState({ records: [], loading: true, refreshing: false, error: '' });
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
      const response = await getAdminAttendance(token, { date, status, search, signal: controller.signal });
      if (requestRef.current !== requestId) return;
      const normalized = normalizeAdminAttendanceResponse(response);
      if (!normalized.valid) throw new Error('The attendance response is unavailable.');
      setState({ records: normalized.records, loading: false, refreshing: false, error: '' });
      setPage(1);
    } catch (error) {
      if (requestRef.current === requestId) setState((current) => ({ ...current, loading: false, refreshing: false, error: error?.status === 403 ? 'You do not have permission to view Attendance.' : error.message }));
    }
  }, [date, search, status, token]);

  useEffect(() => {
    const timer = setTimeout(() => load(), 300);
    return () => { clearTimeout(timer); requestRef.current += 1; controllerRef.current?.abort(); };
  }, [identity, load]);

  const summary = useMemo(() => summarizeAttendance(state.records), [state.records]);
  const totalPages = Math.max(1, Math.ceil(state.records.length / ATTENDANCE_PAGE_SIZE));
  const items = state.records.slice((page - 1) * ATTENDANCE_PAGE_SIZE, page * ATTENDANCE_PAGE_SIZE);

  return (
    <AdminModuleGuard moduleName={ADMIN_ATTENDANCE_MODULE}>
      <SafeAreaView style={shared.safeArea} edges={['top', 'bottom']}>
        <AdminHeader navigation={navigation} title="Attendance" subtitle="Daily organization attendance" />
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={shared.content}
          refreshControl={<RefreshControl refreshing={state.refreshing} onRefresh={() => load(true)} colors={[colors.primary]} />}
          ListHeaderComponent={(
            <View style={styles.headerContent}>
              <View style={styles.dateRow}>
                <TextInput style={[shared.input, styles.dateInput]} value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" placeholderTextColor={colors.textMuted} />
                <TouchableOpacity style={shared.filterButton} onPress={() => setDate(getLocalDateInput())}><Text style={shared.filterText}>Today</Text></TouchableOpacity>
              </View>
              <AdminSearchField value={search} onChangeText={setSearch} placeholder="Search employee" />
              <AdminFilterChips options={['All', 'Present', 'Absent', 'Late', 'On Leave']} value={status} onChange={setStatus} accessibilityLabel="Attendance status" />
              <View style={styles.summary}>{Object.entries(summary).map(([label, value]) => <View key={label} style={styles.metric}><Text style={styles.metricValue}>{value}</Text><Text style={styles.metricLabel}>{label === 'onLeave' ? 'On leave' : label}</Text></View>)}</View>
            </View>
          )}
          renderItem={({ item }) => (
            <TouchableOpacity style={shared.card} onPress={() => setSelected(item)}>
              <View style={shared.cardRow}><Text style={shared.cardTitle} numberOfLines={1}>{item.employeeName}</Text><AdminBadge label={item.status} tone={getStatusTone(item.status)} /></View>
              <Text style={shared.cardMeta}>{displayValue(item.employeeId)} · {displayValue(item.department)}</Text>
              <Text style={shared.cardMeta}>In {displayValue(item.checkIn)} · Out {displayValue(item.checkOut)}</Text>
              <Text style={shared.cardMeta}>Duration {displayValue(item.workingDuration)}</Text>
            </TouchableOpacity>
          )}
          ListEmptyComponent={state.loading ? <AdminMessage loading title="Loading attendance..." /> : <AdminMessage icon={state.error ? 'alert-circle-outline' : 'calendar-outline'} title={state.error ? 'Unable to load attendance' : 'No attendance records'} message={state.error || 'No records match the selected date and filters.'} onRetry={state.error ? load : undefined} />}
          ListFooterComponent={state.records.length ? <AdminPagination page={page} totalPages={totalPages} onChange={setPage} /> : null}
        />
        <AdminDetailSheet visible={Boolean(selected)} title="Attendance details" subtitle={selected?.employeeName} onClose={() => setSelected(null)}>
          {selected ? [['Employee ID', selected.employeeId], ['Status', selected.status], ['Check in', selected.checkIn], ['Check out', selected.checkOut], ['Working duration', selected.workingDuration], ['Check-in location', selected.checkInAddress], ['Check-out location', selected.checkOutAddress]].map(([label, value]) => <View key={label} style={styles.detail}><Text style={shared.label}>{label}</Text><Text style={shared.value}>{displayValue(value)}</Text></View>) : null}
        </AdminDetailSheet>
      </SafeAreaView>
    </AdminModuleGuard>
  );
}

const styles = StyleSheet.create({
  headerContent: { gap: spacing.md }, dateRow: { flexDirection: 'row', gap: spacing.md }, dateInput: { flex: 1 },
  summary: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }, metric: { width: '48%', minHeight: 64, padding: spacing.md, backgroundColor: colors.primaryTint, borderRadius: 8 },
  metricValue: { color: colors.textHeading, fontWeight: '800', fontSize: 18 }, metricLabel: { marginTop: 3, color: colors.textSecondary, fontSize: 11, textTransform: 'capitalize' },
  detail: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
});
