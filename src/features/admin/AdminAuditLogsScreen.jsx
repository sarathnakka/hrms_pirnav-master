import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Modal, RefreshControl, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, spacing } from '../../theme';
import { useAuth } from '../auth/AuthContext';
import { AdminBadge, AdminHeader, AdminMessage, AdminModuleGuard, adminPhase3Styles as shared, displayValue, getStatusTone } from './AdminPhase3Components';
import { getAuditLog, getAuditLogs, getAuditSummary } from './adminPhase5Api';
import { ADMIN_PHASE5_MODULES, normalizeAuditDetails, normalizeAuditPage, normalizeAuditSummary, PHASE5_PAGE_SIZE } from './adminPhase5Model';

export default function AdminAuditLogsScreen({ navigation }) {
  const { token, user } = useAuth();
  const [state, setState] = useState({ items: [], summary: null, page: 1, totalPages: 1, total: 0, loading: true, refreshing: false, error: '' });
  const [filters, setFilters] = useState({ search: '', module: '', action: '' });
  const [query, setQuery] = useState(filters);
  const [details, setDetails] = useState({ item: null, loading: false, error: '' });
  const requestRef = useRef(0);
  const detailRef = useRef(0);
  const controllerRef = useRef(null);
  const identity = `${user?.id ?? user?.Id ?? ''}:${token || ''}`;

  useEffect(() => { const timer = setTimeout(() => setQuery({ search: filters.search.trim(), module: filters.module.trim(), action: filters.action.trim() }), 350); return () => clearTimeout(timer); }, [filters]);

  const load = useCallback(async ({ page = 1, refreshing = false } = {}) => {
    const requestId = ++requestRef.current;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState((current) => ({ ...current, loading: !refreshing, refreshing, error: '' }));
    try {
      const params = { Page: page, PageSize: PHASE5_PAGE_SIZE, ...(query.search ? { Search: query.search } : {}), ...(query.module ? { Module: query.module } : {}), ...(query.action ? { Action: query.action } : {}) };
      const [pageResponse, summaryResponse] = await Promise.all([getAuditLogs(token, params, { signal: controller.signal }), getAuditSummary(token, { signal: controller.signal })]);
      if (requestRef.current !== requestId) return;
      const normalized = normalizeAuditPage(pageResponse);
      if (!normalized.valid) throw new Error('The audit log response could not be verified.');
      setState({ ...normalized, summary: normalizeAuditSummary(summaryResponse), loading: false, refreshing: false, error: '' });
    } catch (error) {
      if (requestRef.current !== requestId) return;
      setState((current) => ({ ...current, loading: false, refreshing: false, error: error?.status === 403 ? 'You do not have permission to view Audit Logs.' : error.message }));
    }
  }, [query, token]);

  useEffect(() => { load({ page: 1 }); }, [load]);
  useEffect(() => {
    setState({ items: [], summary: null, page: 1, totalPages: 1, total: 0, loading: true, refreshing: false, error: '' });
    setFilters({ search: '', module: '', action: '' }); setQuery({ search: '', module: '', action: '' }); setDetails({ item: null, loading: false, error: '' });
    return () => { requestRef.current += 1; detailRef.current += 1; controllerRef.current?.abort(); };
  }, [identity]);

  const openDetails = async (item) => {
    const requestId = ++detailRef.current;
    setDetails({ item, loading: true, error: '' });
    try {
      const normalized = normalizeAuditDetails(await getAuditLog(token, item.id));
      if (detailRef.current !== requestId) return;
      setDetails({ item: normalized || item, loading: false, error: normalized ? '' : 'Details are unavailable.' });
    } catch (error) {
      if (detailRef.current === requestId) setDetails({ item, loading: false, error: error?.message || 'Unable to load details.' });
    }
  };
  const closeDetails = () => { detailRef.current += 1; setDetails({ item: null, loading: false, error: '' }); };
  const updateFilter = (key, value) => setFilters((current) => ({ ...current, [key]: value }));
  const summary = state.summary;

  return <AdminModuleGuard moduleName={ADMIN_PHASE5_MODULES.AUDIT_LOGS}><SafeAreaView style={shared.safeArea} edges={['top', 'bottom']}><AdminHeader navigation={navigation} title="Audit Logs" subtitle="Read-only organization activity" /><FlatList data={state.items} keyExtractor={(item) => String(item.id)} contentContainerStyle={shared.content} refreshControl={<RefreshControl refreshing={state.refreshing} onRefresh={() => load({ page: state.page, refreshing: true })} colors={[colors.primary]} />} ListHeaderComponent={<View style={styles.header}>{summary ? <View style={styles.summaryRow}><View style={styles.metric}><Text style={shared.label}>Activities</Text><Text style={styles.metricValue}>{displayValue(summary.total)}</Text></View><View style={styles.metric}><Text style={shared.label}>Unique users</Text><Text style={styles.metricValue}>{displayValue(summary.users)}</Text></View></View> : null}<TextInput style={shared.input} value={filters.search} onChangeText={(value) => updateFilter('search', value)} placeholder="Search audit activity" placeholderTextColor={colors.textMuted} /><View style={styles.filterRow}><TextInput style={[shared.input, styles.filter]} value={filters.module} onChangeText={(value) => updateFilter('module', value)} placeholder="Module" placeholderTextColor={colors.textMuted} /><TextInput style={[shared.input, styles.filter]} value={filters.action} onChangeText={(value) => updateFilter('action', value)} placeholder="Action" placeholderTextColor={colors.textMuted} /></View></View>} renderItem={({ item }) => <TouchableOpacity style={shared.card} onPress={() => openDetails(item)}><View style={shared.cardRow}><View style={styles.copy}><Text style={shared.cardTitle} numberOfLines={1}>{displayValue(item.action)}</Text><Text style={shared.cardMeta} numberOfLines={2}>{displayValue(item.module)} · {displayValue(item.actor || item.actorId)}</Text><Text style={styles.timestamp}>{displayValue(item.createdAt)}</Text></View>{item.statusCode !== null ? <AdminBadge label={String(item.statusCode)} tone={getStatusTone(item.statusCode < 400 ? 'Success' : 'Failed')} /> : null}</View></TouchableOpacity>} ListEmptyComponent={state.loading ? <AdminMessage loading title="Loading audit logs..." /> : <AdminMessage icon={state.error ? 'alert-circle-outline' : 'shield-checkmark-outline'} title={state.error ? 'Unable to load audit logs' : 'No audit activity found'} message={state.error || 'No audit records match the current filters.'} onRetry={state.error ? () => load({ page: 1 }) : undefined} />} ListFooterComponent={state.items.length ? <View style={shared.pagination}><TouchableOpacity disabled={state.page <= 1} style={[shared.filterButton, state.page <= 1 && shared.actionDisabled]} onPress={() => load({ page: state.page - 1 })}><Text style={shared.filterText}>Previous</Text></TouchableOpacity><Text style={shared.pageText}>{state.page} / {state.totalPages} · {state.total}</Text><TouchableOpacity disabled={state.page >= state.totalPages} style={[shared.filterButton, state.page >= state.totalPages && shared.actionDisabled]} onPress={() => load({ page: state.page + 1 })}><Text style={shared.filterText}>Next</Text></TouchableOpacity></View> : null} /><Modal visible={Boolean(details.item)} transparent animationType="fade" onRequestClose={closeDetails}><View style={styles.backdrop}><View style={styles.sheet}>{details.loading ? <AdminMessage loading title="Loading audit details..." /> : <><Text style={shared.sectionTitle}>{details.item?.action || 'Audit activity'}</Text>{details.error ? <Text style={styles.error}>{details.error}</Text> : null}{[['Actor', details.item?.actor || details.item?.actorId], ['Role', details.item?.role], ['Module', details.item?.module], ['Entity', [details.item?.entity, details.item?.entityId].filter(Boolean).join(' · ')], ['Description', details.item?.description], ['Method', details.item?.method], ['Status', details.item?.statusCode], ['Timestamp', details.item?.createdAt], ['Previous values', details.item?.oldValues], ['New values', details.item?.newValues]].map(([label, value]) => <View key={label} style={styles.detail}><Text style={shared.label}>{label}</Text><Text style={[shared.value, styles.detailValue]}>{displayValue(value)}</Text></View>)}<TouchableOpacity style={shared.action} onPress={closeDetails}><Text style={shared.actionText}>Close</Text></TouchableOpacity></>}</View></View></Modal></SafeAreaView></AdminModuleGuard>;
}

const styles = StyleSheet.create({ header: { gap: spacing.md }, summaryRow: { flexDirection: 'row', gap: spacing.md }, metric: { flex: 1, padding: spacing.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: 8 }, metricValue: { marginTop: spacing.sm, color: colors.textPrimary, fontSize: 20, fontWeight: '800' }, filterRow: { flexDirection: 'row', gap: spacing.md }, filter: { flex: 1 }, copy: { flex: 1, minWidth: 0 }, timestamp: { marginTop: spacing.sm, color: colors.textMuted, fontSize: 12 }, backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay }, sheet: { maxHeight: '88%', gap: spacing.md, padding: spacing.xxl, paddingBottom: spacing.xxxl, backgroundColor: colors.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16 }, detail: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider }, detailValue: { fontFamily: undefined }, error: { color: colors.error } });
