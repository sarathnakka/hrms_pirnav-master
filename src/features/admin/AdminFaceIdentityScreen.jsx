import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Modal, RefreshControl, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, spacing } from '../../theme';
import { useAuth } from '../auth/AuthContext';
import { AdminBadge, AdminHeader, AdminMessage, AdminModuleGuard, adminPhase3Styles as shared, displayValue, getStatusTone } from './AdminPhase3Components';
import { getFaceIdentityRegistration, getFaceIdentityRegistrations, getFaceIdentitySummary } from './adminPhase5Api';
import { ADMIN_PHASE5_MODULES, normalizeFaceDetails, normalizeFacePage, normalizeFaceSummary, PHASE5_PAGE_SIZE } from './adminPhase5Model';

export default function AdminFaceIdentityScreen({ navigation }) {
  const { token, user } = useAuth();
  const [state, setState] = useState({ items: [], summary: null, page: 1, totalPages: 1, total: 0, loading: true, refreshing: false, error: '' });
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [details, setDetails] = useState({ item: null, loading: false, error: '' });
  const requestRef = useRef(0);
  const detailRef = useRef(0);
  const controllerRef = useRef(null);
  const identity = `${user?.id ?? user?.Id ?? ''}:${token || ''}`;

  useEffect(() => { const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350); return () => clearTimeout(timer); }, [search]);

  const load = useCallback(async ({ page = 1, refreshing = false } = {}) => {
    const requestId = ++requestRef.current;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState((current) => ({ ...current, loading: !refreshing, refreshing, error: '' }));
    try {
      const [pageResponse, summaryResponse] = await Promise.all([
        getFaceIdentityRegistrations(token, { search: debouncedSearch, status: 'All', pageNumber: page, pageSize: PHASE5_PAGE_SIZE }, { signal: controller.signal }),
        getFaceIdentitySummary(token, { signal: controller.signal }),
      ]);
      if (requestRef.current !== requestId) return;
      const normalized = normalizeFacePage(pageResponse);
      if (!normalized.valid) throw new Error('The Face Identity response could not be verified.');
      setState({ ...normalized, summary: normalizeFaceSummary(summaryResponse), loading: false, refreshing: false, error: '' });
    } catch (error) {
      if (requestRef.current !== requestId) return;
      setState((current) => ({ ...current, loading: false, refreshing: false, error: error?.status === 403 ? 'You do not have permission to view Face Identity.' : error.message }));
    }
  }, [debouncedSearch, token]);

  useEffect(() => { load({ page: 1 }); }, [load]);
  useEffect(() => {
    setState({ items: [], summary: null, page: 1, totalPages: 1, total: 0, loading: true, refreshing: false, error: '' });
    setSearch(''); setDetails({ item: null, loading: false, error: '' });
    return () => { requestRef.current += 1; detailRef.current += 1; controllerRef.current?.abort(); };
  }, [identity]);

  const openDetails = async (item) => {
    const requestId = ++detailRef.current;
    setDetails({ item, loading: true, error: '' });
    try {
      const normalized = normalizeFaceDetails(await getFaceIdentityRegistration(token, item.employeeId));
      if (detailRef.current !== requestId) return;
      setDetails({ item: normalized || item, loading: false, error: normalized ? '' : 'Details are unavailable.' });
    } catch (error) {
      if (detailRef.current === requestId) setDetails({ item, loading: false, error: error?.message || 'Unable to load details.' });
    }
  };
  const closeDetails = () => { detailRef.current += 1; setDetails({ item: null, loading: false, error: '' }); };
  const summary = state.summary;

  return <AdminModuleGuard moduleName={ADMIN_PHASE5_MODULES.FACE_IDENTITY}><SafeAreaView style={shared.safeArea} edges={['top', 'bottom']}><AdminHeader navigation={navigation} title="Face Identity" subtitle="Registration status overview" /><FlatList data={state.items} keyExtractor={(item) => item.employeeId} contentContainerStyle={shared.content} refreshControl={<RefreshControl refreshing={state.refreshing} onRefresh={() => load({ page: state.page, refreshing: true })} colors={[colors.primary]} />} ListHeaderComponent={<View style={styles.header}>{summary ? <View style={styles.summaryRow}>{[['Total', summary.total], ['Registered', summary.registered], ['Not registered', summary.unregistered], ['Needs update', summary.reRegistration]].map(([label, value]) => <View key={label} style={styles.metric}><Text style={shared.label}>{label}</Text><Text style={styles.metricValue}>{displayValue(value)}</Text></View>)}</View> : null}<TextInput style={shared.input} value={search} onChangeText={setSearch} placeholder="Search employee" placeholderTextColor={colors.textMuted} /><Text style={styles.notice}>Read-only. Registered images, history, registration, re-registration, revoke, and alternative attendance are unavailable because granular backend permission enforcement is incomplete.</Text></View>} renderItem={({ item }) => <TouchableOpacity style={shared.card} onPress={() => openDetails(item)}><View style={shared.cardRow}><View style={styles.copy}><Text style={shared.cardTitle} numberOfLines={1}>{displayValue(item.employeeName || item.employeeId)}</Text><Text style={shared.cardMeta}>{item.employeeId}{item.department ? ` · ${item.department}` : ''}</Text></View><AdminBadge label={displayValue(item.status)} tone={getStatusTone(item.status)} /></View></TouchableOpacity>} ListEmptyComponent={state.loading ? <AdminMessage loading title="Loading Face Identity..." /> : <AdminMessage icon={state.error ? 'alert-circle-outline' : 'scan-outline'} title={state.error ? 'Unable to load Face Identity' : 'No registrations found'} message={state.error || 'No employees match the current search.'} onRetry={state.error ? () => load({ page: 1 }) : undefined} />} ListFooterComponent={state.items.length ? <View style={shared.pagination}><TouchableOpacity disabled={state.page <= 1} style={[shared.filterButton, state.page <= 1 && shared.actionDisabled]} onPress={() => load({ page: state.page - 1 })}><Text style={shared.filterText}>Previous</Text></TouchableOpacity><Text style={shared.pageText}>{state.page} / {state.totalPages} · {state.total}</Text><TouchableOpacity disabled={state.page >= state.totalPages} style={[shared.filterButton, state.page >= state.totalPages && shared.actionDisabled]} onPress={() => load({ page: state.page + 1 })}><Text style={shared.filterText}>Next</Text></TouchableOpacity></View> : null} /><Modal visible={Boolean(details.item)} transparent animationType="fade" onRequestClose={closeDetails}><View style={styles.backdrop}><View style={styles.sheet}>{details.loading ? <AdminMessage loading title="Loading details..." /> : <><Text style={shared.sectionTitle}>{details.item?.employeeName || details.item?.employeeId}</Text>{details.error ? <Text style={styles.error}>{details.error}</Text> : null}{[['Employee ID', details.item?.employeeId], ['Department', details.item?.department], ['Role', details.item?.role], ['Status', details.item?.status], ['Registered', details.item?.registeredAt], ['Last verified', details.item?.lastVerifiedAt]].map(([label, value]) => <View key={label} style={styles.detail}><Text style={shared.label}>{label}</Text><Text style={shared.value}>{displayValue(value)}</Text></View>)}<TouchableOpacity style={shared.action} onPress={closeDetails}><Text style={shared.actionText}>Close</Text></TouchableOpacity></>}</View></View></Modal></SafeAreaView></AdminModuleGuard>;
}

const styles = StyleSheet.create({ header: { gap: spacing.md }, summaryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }, metric: { minWidth: 130, flexGrow: 1, flexBasis: '45%', padding: spacing.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: 8 }, metricValue: { marginTop: spacing.sm, color: colors.textPrimary, fontSize: 20, fontWeight: '800' }, notice: { color: colors.textMuted, fontSize: 12, lineHeight: 17 }, copy: { flex: 1, minWidth: 0 }, backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay }, sheet: { maxHeight: '85%', gap: spacing.md, padding: spacing.xxl, paddingBottom: spacing.xxxl, backgroundColor: colors.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16 }, detail: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider }, error: { color: colors.error } });
