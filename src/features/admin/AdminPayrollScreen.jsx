import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, RefreshControl, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Sharing from 'expo-sharing';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, spacing } from '../../theme';
import { useAuth } from '../auth/AuthContext';
import { AdminHeader, AdminMessage, AdminModuleGuard, adminPhase3Styles as shared, displayValue } from './AdminPhase3Components';
import { getAdminPayroll } from './adminPhase5Api';
import { ADMIN_PHASE5_MODULES, formatMoney, normalizePayroll, PHASE5_PAGE_SIZE } from './adminPhase5Model';
import { cleanupAdminDocument, getAdminPayslipPreview } from './adminPayrollFiles';

export default function AdminPayrollScreen({ navigation }) {
  const { token, user } = useAuth();
  const [state, setState] = useState({ items: [], loading: true, refreshing: false, error: '' });
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [previewing, setPreviewing] = useState(null);
  const requestRef = useRef(0);
  const fileRequestRef = useRef(0);
  const controllerRef = useRef(null);
  const fileRef = useRef(null);
  const mountedRef = useRef(false);
  const identity = `${user?.id ?? user?.Id ?? ''}:${token || ''}`;

  const load = useCallback(async (refreshing = false) => {
    const requestId = ++requestRef.current;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState((current) => ({ ...current, loading: !refreshing, refreshing, error: '' }));
    try {
      const normalized = normalizePayroll(await getAdminPayroll(token, { signal: controller.signal }));
      if (requestRef.current !== requestId) return;
      if (!normalized.valid) throw new Error('The payroll response could not be verified.');
      setState({ items: normalized.items, loading: false, refreshing: false, error: '' });
      setPage(1);
    } catch (error) {
      if (requestRef.current !== requestId) return;
      setState((current) => ({ ...current, loading: false, refreshing: false, error: error?.status === 403 ? 'You do not have permission to view Payroll.' : error.message }));
    }
  }, [token]);

  useEffect(() => {
    mountedRef.current = true;
    setState({ items: [], loading: true, refreshing: false, error: '' });
    setSearch(''); setPage(1); setPreviewing(null);
    load();
    return () => {
      requestRef.current += 1;
      fileRequestRef.current += 1;
      mountedRef.current = false;
      controllerRef.current?.abort();
      cleanupAdminDocument(fileRef.current);
      fileRef.current = null;
    };
  }, [identity, load]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return query ? state.items.filter((item) => `${item.employeeName} ${item.employeeId} ${item.month} ${item.year}`.toLowerCase().includes(query)) : state.items;
  }, [search, state.items]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PHASE5_PAGE_SIZE));
  const visible = filtered.slice((page - 1) * PHASE5_PAGE_SIZE, page * PHASE5_PAGE_SIZE);
  useEffect(() => setPage(1), [search]);

  const preview = async (item) => {
    if (previewing !== null) return;
    const fileRequestId = ++fileRequestRef.current;
    setPreviewing(item.id);
    try {
      await cleanupAdminDocument(fileRef.current);
      const file = await getAdminPayslipPreview(item.id, token, `Payslip-${item.employeeId}-${item.month}-${item.year}.pdf`);
      if (fileRequestRef.current !== fileRequestId || !mountedRef.current) {
        await cleanupAdminDocument(file);
        return;
      }
      fileRef.current = file;
      if (!await Sharing.isAvailableAsync()) throw new Error('No PDF viewer is available on this device.');
      await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'View payslip' });
    } catch (error) {
      if (fileRequestRef.current === fileRequestId && mountedRef.current) Alert.alert('Unable to open payslip', error?.message || 'Please try again.');
    } finally {
      if (fileRequestRef.current === fileRequestId) {
        await cleanupAdminDocument(fileRef.current);
        fileRef.current = null;
        if (mountedRef.current) setPreviewing(null);
      }
    }
  };

  const renderItem = ({ item }) => (
    <View style={shared.card}>
      <View style={shared.cardRow}>
        <View style={styles.copy}><Text style={shared.cardTitle} numberOfLines={1}>{displayValue(item.employeeName || item.employeeId)}</Text><Text style={shared.cardMeta}>{item.month} {item.year || ''} · {item.employeeId}</Text></View>
        <TouchableOpacity style={styles.preview} disabled={previewing !== null} onPress={() => preview(item)}>{previewing === item.id ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name="eye-outline" size={20} color={colors.primary} />}</TouchableOpacity>
      </View>
      <View style={styles.moneyRow}><View><Text style={shared.label}>Gross</Text><Text style={styles.money}>{formatMoney(item.gross)}</Text></View><View><Text style={shared.label}>Deductions</Text><Text style={styles.money}>{formatMoney(item.deductions)}</Text></View><View><Text style={shared.label}>Net</Text><Text style={styles.money}>{formatMoney(item.net)}</Text></View></View>
    </View>
  );

  return <AdminModuleGuard moduleName={ADMIN_PHASE5_MODULES.PAYROLL}><SafeAreaView style={shared.safeArea} edges={['top', 'bottom']}><AdminHeader navigation={navigation} title="Payroll" subtitle="Generated Admin payslips" /><FlatList data={visible} keyExtractor={(item) => String(item.id)} renderItem={renderItem} contentContainerStyle={shared.content} refreshControl={<RefreshControl refreshing={state.refreshing} onRefresh={() => load(true)} colors={[colors.primary]} />} ListHeaderComponent={<View style={styles.header}><TextInput style={shared.input} value={search} onChangeText={setSearch} placeholder="Search employee or payroll period" placeholderTextColor={colors.textMuted} /><Text style={styles.notice}>Read-only. Salary structures and payroll mutations are unavailable until backend authorization and tenant enforcement are complete.</Text></View>} ListEmptyComponent={state.loading ? <AdminMessage loading title="Loading payroll..." /> : <AdminMessage icon={state.error ? 'alert-circle-outline' : 'wallet-outline'} title={state.error ? 'Unable to load payroll' : 'No payroll records found'} message={state.error || 'No generated payslips match the current search.'} onRetry={state.error ? load : undefined} />} ListFooterComponent={filtered.length ? <View style={shared.pagination}><TouchableOpacity disabled={page === 1} style={[shared.filterButton, page === 1 && shared.actionDisabled]} onPress={() => setPage((value) => value - 1)}><Text style={shared.filterText}>Previous</Text></TouchableOpacity><Text style={shared.pageText}>{page} / {totalPages} · {filtered.length}</Text><TouchableOpacity disabled={page === totalPages} style={[shared.filterButton, page === totalPages && shared.actionDisabled]} onPress={() => setPage((value) => value + 1)}><Text style={shared.filterText}>Next</Text></TouchableOpacity></View> : null} /></SafeAreaView></AdminModuleGuard>;
}

const styles = StyleSheet.create({ header: { gap: spacing.md }, notice: { color: colors.textMuted, fontSize: 12, lineHeight: 17 }, copy: { flex: 1, minWidth: 0 }, preview: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, moneyRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xxl, marginTop: spacing.lg }, money: { color: colors.textPrimary, fontWeight: '700', marginTop: spacing.xs } });
