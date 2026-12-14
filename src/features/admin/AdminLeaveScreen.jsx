import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Modal, RefreshControl, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, spacing } from '../../theme';
import { useAuth } from '../auth/AuthContext';
import { getAdminLeaveRequests, getAdminWfhRequests, updateAdminLeaveStatus, updateAdminWfhStatus } from './adminLeaveApi';
import { ADMIN_LEAVE_MODULE, canMutateRequest, filterAdminRequests, normalizeAdminRequestResponse } from './adminLeaveModel';
import { AdminBadge, AdminHeader, AdminMessage, AdminModuleGuard, adminPhase3Styles as shared, displayValue, getStatusTone } from './AdminPhase3Components';
import { useAdminPermissions } from './AdminPermissionContext';

export default function AdminLeaveScreen({ navigation }) {
  const { token, user } = useAuth();
  const { canEdit } = useAdminPermissions();
  const [state, setState] = useState({ requests: [], loading: true, refreshing: false, error: '' });
  const [type, setType] = useState('All');
  const [status, setStatus] = useState('Pending');
  const [action, setAction] = useState(null);
  const [remark, setRemark] = useState('');
  const [actionError, setActionError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const requestRef = useRef(0);
  const mutationRef = useRef(false);
  const identity = `${user?.id ?? user?.Id ?? ''}:${token || ''}`;

  const load = useCallback(async (refreshing = false) => {
    const requestId = ++requestRef.current;
    setState((current) => ({ ...current, loading: !refreshing, refreshing, error: '' }));
    try {
      const [leaveResult, wfhResult] = await Promise.allSettled([
        getAdminLeaveRequests(token), getAdminWfhRequests(token),
      ]);
      if (requestRef.current !== requestId) return;
      const leaves = leaveResult.status === 'fulfilled' ? normalizeAdminRequestResponse(leaveResult.value, 'Leave') : { valid: false, requests: [] };
      const wfh = wfhResult.status === 'fulfilled' ? normalizeAdminRequestResponse(wfhResult.value, 'WFH') : { valid: false, requests: [] };
      if (!leaves.valid && !wfh.valid) throw leaveResult.reason || wfhResult.reason || new Error('Requests are unavailable.');
      setState({ requests: [...leaves.requests, ...wfh.requests], loading: false, refreshing: false, error: !leaves.valid || !wfh.valid ? 'Some request information is unavailable.' : '' });
    } catch (error) {
      if (requestRef.current === requestId) setState((current) => ({ ...current, loading: false, refreshing: false, error: error?.status === 403 ? 'You do not have permission to view Leave Management.' : error.message }));
    }
  }, [token]);

  useEffect(() => { setState({ requests: [], loading: true, refreshing: false, error: '' }); load(); return () => { requestRef.current += 1; }; }, [identity, load]);
  const requests = useMemo(() => filterAdminRequests(state.requests, type, status), [state.requests, status, type]);

  const openAction = (request, decision) => {
    if (!canMutateRequest(request, canEdit(ADMIN_LEAVE_MODULE))) return;
    setAction({ request, decision });
    setRemark('');
    setActionError('');
  };

  const submitAction = () => {
    if (!action || mutationRef.current) return;
    const rejecting = action.decision === 'Reject';
    if (rejecting && !remark.trim()) {
      setActionError('Enter a rejection reason.');
      return;
    }
    const label = rejecting ? 'reject' : 'approve';
    Alert.alert(`${rejecting ? 'Reject' : 'Approve'} request?`, `Confirm that you want to ${label} this ${action.request.requestType} request.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: rejecting ? 'Reject' : 'Approve', style: rejecting ? 'destructive' : 'default', onPress: async () => {
        if (mutationRef.current) return;
        mutationRef.current = true;
        setSubmitting(true);
        setActionError('');
        try {
          const mutate = action.request.requestType === 'WFH' ? updateAdminWfhStatus : updateAdminLeaveStatus;
          await mutate(token, action.request.id, action.decision, remark);
          await load();
          setAction(null);
        } catch (error) {
          const conflict = error?.status === 409 || error?.status === 400;
          setActionError(conflict ? 'This request may already have been processed. Refresh and review its current status.' : error?.message || 'Unable to update this request.');
        } finally {
          mutationRef.current = false;
          setSubmitting(false);
        }
      } },
    ]);
  };

  return (
    <AdminModuleGuard moduleName={ADMIN_LEAVE_MODULE}>
      <SafeAreaView style={shared.safeArea} edges={['top', 'bottom']}>
        <AdminHeader navigation={navigation} title="Leave & WFH" subtitle="Review organization requests" />
        <FlatList
          data={requests}
          keyExtractor={(item) => item.key}
          contentContainerStyle={shared.content}
          refreshControl={<RefreshControl refreshing={state.refreshing} onRefresh={() => load(true)} colors={[colors.primary]} />}
          ListHeaderComponent={<View style={styles.filters}><View style={shared.filterRow}>{['All', 'Leave', 'WFH'].map((value) => <TouchableOpacity key={value} style={[shared.filterButton, type === value && shared.filterButtonActive]} onPress={() => setType(value)}><Text style={[shared.filterText, type === value && shared.filterTextActive]}>{value}</Text></TouchableOpacity>)}</View><View style={shared.filterRow}>{['All', 'Pending', 'Approved', 'Rejected', 'Cancelled'].map((value) => <TouchableOpacity key={value} style={[shared.filterButton, status === value && shared.filterButtonActive]} onPress={() => setStatus(value)}><Text style={[shared.filterText, status === value && shared.filterTextActive]}>{value}</Text></TouchableOpacity>)}</View>{state.error && state.requests.length ? <Text style={styles.partialError}>{state.error}</Text> : null}</View>}
          renderItem={({ item }) => {
            const actionable = canMutateRequest(item, canEdit(ADMIN_LEAVE_MODULE));
            return <View style={shared.card}><View style={shared.cardRow}><Text style={shared.cardTitle}>{item.employeeName}</Text><AdminBadge label={item.status} tone={getStatusTone(item.status)} /></View><Text style={shared.cardMeta}>{item.requestType} · {displayValue(item.leaveType)}</Text><Text style={shared.cardMeta}>{displayValue(item.fromDate)} to {displayValue(item.toDate)}</Text><Text style={shared.cardMeta}>{displayValue(item.reason)}</Text>{item.hasAttachment ? <Text style={styles.attachment}>Attachment available · Preview omitted because the secure MIME/download contract is unclear.</Text> : null}{actionable ? <View style={shared.actions}><TouchableOpacity style={shared.action} onPress={() => openAction(item, item.requestType === 'WFH' ? 'ApproveAsWFH' : 'ApproveAsLeave')}><Text style={shared.actionText}>Approve</Text></TouchableOpacity><TouchableOpacity style={[shared.action, shared.actionDanger]} onPress={() => openAction(item, 'Reject')}><Text style={shared.actionText}>Reject</Text></TouchableOpacity></View> : null}</View>;
          }}
          ListEmptyComponent={state.loading ? <AdminMessage loading title="Loading requests..." /> : <AdminMessage icon={state.error ? 'alert-circle-outline' : 'document-text-outline'} title={state.error ? 'Unable to load requests' : 'No requests found'} message={state.error || 'No requests match the current filters.'} onRetry={state.error ? load : undefined} />}
        />
        <Modal visible={Boolean(action)} transparent animationType="fade" onRequestClose={() => !submitting && setAction(null)}>
          <View style={styles.modalBackdrop}><View style={styles.modalCard}><Text style={shared.sectionTitle}>{action?.decision === 'Reject' ? 'Reject' : 'Approve'} {action?.request?.requestType}</Text><Text style={shared.cardMeta}>{action?.request?.employeeName}</Text><TextInput style={[shared.input, styles.remark]} multiline value={remark} onChangeText={(value) => { setRemark(value); setActionError(''); }} placeholder={action?.decision === 'Reject' ? 'Rejection reason' : 'Approval remark (optional)'} placeholderTextColor={colors.textMuted} editable={!submitting} />{actionError ? <Text style={styles.actionError}>{actionError}</Text> : null}<View style={shared.actions}><TouchableOpacity disabled={submitting} style={[shared.filterButton, styles.cancel]} onPress={() => setAction(null)}><Text style={shared.filterText}>Cancel</Text></TouchableOpacity><TouchableOpacity disabled={submitting} style={[shared.action, action?.decision === 'Reject' && shared.actionDanger, submitting && shared.actionDisabled]} onPress={submitAction}><Text style={shared.actionText}>{submitting ? 'Updating...' : 'Continue'}</Text></TouchableOpacity></View></View></View>
        </Modal>
      </SafeAreaView>
    </AdminModuleGuard>
  );
}

const styles = StyleSheet.create({
  filters: { gap: spacing.md }, partialError: { color: colors.warning, fontSize: 12 }, attachment: { marginTop: spacing.md, color: colors.textMuted, fontSize: 12, lineHeight: 17 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay }, modalCard: { padding: spacing.xxl, paddingBottom: spacing.xxxl, backgroundColor: colors.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16 }, remark: { minHeight: 90, marginTop: spacing.lg, textAlignVertical: 'top' }, actionError: { marginTop: spacing.md, color: colors.error, lineHeight: 18 }, cancel: { flex: 1, alignItems: 'center' },
});
