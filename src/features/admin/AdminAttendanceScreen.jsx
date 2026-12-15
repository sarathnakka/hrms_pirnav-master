import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Modal, RefreshControl, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, spacing } from '../../theme';
import { useAuth } from '../auth/AuthContext';
import { getAdminAttendance } from './adminAttendanceApi';
import { ADMIN_ATTENDANCE_MODULE, ATTENDANCE_PAGE_SIZE, getLocalDateInput, normalizeAdminAttendanceResponse, summarizeAttendance } from './adminAttendanceModel';
import { AdminBadge, AdminHeader, AdminMessage, AdminModuleGuard, adminPhase3Styles as shared, displayValue, getStatusTone } from './AdminPhase3Components';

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
              <TextInput style={shared.input} value={search} onChangeText={setSearch} placeholder="Search employee" placeholderTextColor={colors.textMuted} />
              <View style={shared.filterRow}>{['All', 'Present', 'Absent', 'Late', 'On Leave'].map((item) => <TouchableOpacity key={item} style={[shared.filterButton, status === item && shared.filterButtonActive]} onPress={() => setStatus(item)}><Text style={[shared.filterText, status === item && shared.filterTextActive]}>{item}</Text></TouchableOpacity>)}</View>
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
          ListFooterComponent={state.records.length ? <View style={shared.pagination}><TouchableOpacity disabled={page === 1} style={[shared.filterButton, page === 1 && shared.actionDisabled]} onPress={() => setPage((value) => value - 1)}><Text style={shared.filterText}>Previous</Text></TouchableOpacity><Text style={shared.pageText}>{page} / {totalPages}</Text><TouchableOpacity disabled={page === totalPages} style={[shared.filterButton, page === totalPages && shared.actionDisabled]} onPress={() => setPage((value) => value + 1)}><Text style={shared.filterText}>Next</Text></TouchableOpacity></View> : null}
        />
        <Modal visible={Boolean(selected)} transparent animationType="fade" onRequestClose={() => setSelected(null)}>
          <View style={styles.modalBackdrop}><View style={styles.modalCard}><Text style={shared.sectionTitle}>Attendance details</Text>{selected ? [['Employee', selected.employeeName], ['Employee ID', selected.employeeId], ['Status', selected.status], ['Check in', selected.checkIn], ['Check out', selected.checkOut], ['Working duration', selected.workingDuration], ['Check-in location', selected.checkInAddress], ['Check-out location', selected.checkOutAddress]].map(([label, value]) => <View key={label} style={styles.detail}><Text style={shared.label}>{label}</Text><Text style={shared.value}>{displayValue(value)}</Text></View>) : null}<TouchableOpacity style={shared.action} onPress={() => setSelected(null)}><Text style={shared.actionText}>Close</Text></TouchableOpacity></View></View>
        </Modal>
      </SafeAreaView>
    </AdminModuleGuard>
  );
}

const styles = StyleSheet.create({
  headerContent: { gap: spacing.md }, dateRow: { flexDirection: 'row', gap: spacing.md }, dateInput: { flex: 1 },
  summary: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }, metric: { width: '31%', padding: spacing.md, backgroundColor: colors.primaryTint, borderRadius: 8 },
  metricValue: { color: colors.textHeading, fontWeight: '800', fontSize: 18 }, metricLabel: { marginTop: 3, color: colors.textSecondary, fontSize: 11, textTransform: 'capitalize' },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay }, modalCard: { maxHeight: '85%', gap: spacing.md, padding: spacing.xxl, paddingBottom: spacing.xxxl, backgroundColor: colors.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16 }, detail: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
});
