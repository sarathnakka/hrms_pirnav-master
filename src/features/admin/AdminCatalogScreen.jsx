import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Modal, RefreshControl, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, spacing } from '../../theme';
import { useAuth } from '../auth/AuthContext';
import { getAdminPhase4Details, getAdminPhase4List } from './adminPhase4Api';
import { filterPhase4Items, normalizePhase4Details, normalizePhase4Response, paginatePhase4Items } from './adminPhase4Model';
import { AdminBadge, AdminHeader, AdminMessage, AdminModuleGuard, adminPhase3Styles as shared, displayValue, getStatusTone } from './AdminPhase3Components';

export default function AdminCatalogScreen({ navigation, config }) {
  const { token, user } = useAuth();
  const [state, setState] = useState({ items: [], loading: true, refreshing: false, error: '' });
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('All');
  const [page, setPage] = useState(1);
  const [details, setDetails] = useState({ item: null, loading: false, error: '' });
  const requestRef = useRef(0);
  const detailRef = useRef(0);
  const controllerRef = useRef(null);
  const identity = `${user?.id ?? user?.Id ?? ''}:${token || ''}`;

  const load = useCallback(async (refreshing = false) => {
    const requestId = ++requestRef.current;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState((current) => ({ ...current, loading: !refreshing, refreshing, error: '' }));
    try {
      const response = await getAdminPhase4List(token, config.listEndpoint, { signal: controller.signal });
      if (requestRef.current !== requestId) return;
      const normalized = normalizePhase4Response(response, config.kind);
      if (!normalized.valid) throw new Error(`The ${config.title.toLowerCase()} response is unavailable.`);
      setState({ items: normalized.items, loading: false, refreshing: false, error: '' });
      setPage(1);
    } catch (error) {
      if (requestRef.current !== requestId) return;
      setState((current) => ({ ...current, loading: false, refreshing: false, error: error?.status === 403 ? `You do not have permission to view ${config.moduleName}.` : error.message }));
    }
  }, [config.kind, config.listEndpoint, config.moduleName, config.title, token]);

  useEffect(() => {
    setState({ items: [], loading: true, refreshing: false, error: '' });
    setSearch(''); setStatus('All'); setPage(1); setDetails({ item: null, loading: false, error: '' });
    load();
    return () => { requestRef.current += 1; detailRef.current += 1; controllerRef.current?.abort(); };
  }, [identity, load]);

  const openDetails = async (item) => {
    const requestId = ++detailRef.current;
    setDetails({ item, loading: Boolean(config.detailEndpoint), error: '' });
    if (!config.detailEndpoint) return;
    try {
      const identifier = item.detailId || item.id;
      const response = await getAdminPhase4Details(token, config.detailEndpoint(identifier));
      if (detailRef.current !== requestId) return;
      const normalized = normalizePhase4Details(response, config.kind);
      setDetails({ item: normalized || item, loading: false, error: normalized ? '' : 'Details are unavailable.' });
    } catch (error) {
      if (detailRef.current === requestId) setDetails({ item, loading: false, error: error.message || 'Unable to load details.' });
    }
  };

  const statuses = useMemo(() => ['All', ...new Set(state.items.map((item) => item.status).filter(Boolean))].slice(0, 6), [state.items]);
  const filtered = useMemo(() => filterPhase4Items(state.items, search, status), [search, state.items, status]);
  const paged = useMemo(() => paginatePhase4Items(filtered, page), [filtered, page]);
  useEffect(() => setPage(1), [search, status]);

  return (
    <AdminModuleGuard moduleName={config.moduleName}>
      <SafeAreaView style={shared.safeArea} edges={['top', 'bottom']}>
        <AdminHeader navigation={navigation} title={config.title} subtitle={config.subtitle} />
        <FlatList
          data={paged.items}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={shared.content}
          refreshControl={<RefreshControl refreshing={state.refreshing} onRefresh={() => load(true)} colors={[colors.primary]} />}
          ListHeaderComponent={<View style={styles.filters}><TextInput style={shared.input} value={search} onChangeText={setSearch} placeholder={`Search ${config.title.toLowerCase()}`} placeholderTextColor={colors.textMuted} />{statuses.length > 1 ? <View style={shared.filterRow}>{statuses.map((value) => <TouchableOpacity key={value} style={[shared.filterButton, status === value && shared.filterButtonActive]} onPress={() => setStatus(value)}><Text style={[shared.filterText, status === value && shared.filterTextActive]}>{value}</Text></TouchableOpacity>)}</View> : null}<Text style={styles.readOnly}>Read-only: backend permission and tenant enforcement is not authoritative enough for mobile mutations.</Text></View>}
          renderItem={({ item }) => <TouchableOpacity style={shared.card} onPress={() => openDetails(item)}><View style={shared.cardRow}><View style={styles.cardCopy}><Text style={shared.cardTitle} numberOfLines={1}>{item.title}</Text><Text style={shared.cardMeta} numberOfLines={2}>{displayValue(item.subtitle)}</Text></View>{item.status ? <AdminBadge label={item.status} tone={getStatusTone(item.status)} /> : null}</View></TouchableOpacity>}
          ListEmptyComponent={state.loading ? <AdminMessage loading title={`Loading ${config.title.toLowerCase()}...`} /> : <AdminMessage icon={state.error ? 'alert-circle-outline' : config.emptyIcon} title={state.error ? `Unable to load ${config.title.toLowerCase()}` : `No ${config.title.toLowerCase()} found`} message={state.error || 'No records match the current filters.'} onRetry={state.error ? load : undefined} />}
          ListFooterComponent={filtered.length ? <View style={shared.pagination}><TouchableOpacity disabled={paged.currentPage === 1} style={[shared.filterButton, paged.currentPage === 1 && shared.actionDisabled]} onPress={() => setPage((value) => value - 1)}><Text style={shared.filterText}>Previous</Text></TouchableOpacity><Text style={shared.pageText}>{paged.currentPage} / {paged.totalPages} · {paged.total}</Text><TouchableOpacity disabled={paged.currentPage === paged.totalPages} style={[shared.filterButton, paged.currentPage === paged.totalPages && shared.actionDisabled]} onPress={() => setPage((value) => value + 1)}><Text style={shared.filterText}>Next</Text></TouchableOpacity></View> : null}
        />
        <Modal visible={Boolean(details.item)} transparent animationType="fade" onRequestClose={() => { detailRef.current += 1; setDetails({ item: null, loading: false, error: '' }); }}>
          <View style={styles.backdrop}><View style={styles.sheet}>{details.loading ? <AdminMessage loading title="Loading details..." /> : <><Text style={shared.sectionTitle}>{details.item?.title}</Text>{details.error ? <Text style={styles.error}>{details.error}</Text> : null}{details.item?.fields?.map(([label, value]) => <View key={label} style={styles.detail}><Text style={shared.label}>{label}</Text><Text style={shared.value}>{displayValue(value)}</Text></View>)}<TouchableOpacity style={shared.action} onPress={() => { detailRef.current += 1; setDetails({ item: null, loading: false, error: '' }); }}><Text style={shared.actionText}>Close</Text></TouchableOpacity></>}</View></View>
        </Modal>
      </SafeAreaView>
    </AdminModuleGuard>
  );
}

const styles = StyleSheet.create({
  filters: { gap: spacing.md }, readOnly: { color: colors.textMuted, fontSize: 12, lineHeight: 17 }, cardCopy: { flex: 1, minWidth: 0 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay }, sheet: { maxHeight: '85%', gap: spacing.md, padding: spacing.xxl, paddingBottom: spacing.xxxl, backgroundColor: colors.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  detail: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider }, error: { color: colors.error, lineHeight: 18 },
});
