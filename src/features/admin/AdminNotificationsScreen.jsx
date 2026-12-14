import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, radii, sizes, spacing } from '../../theme';
import { useAuth } from '../auth/AuthContext';
import { getAdminNotifications, markAdminNotificationRead, markAllAdminNotificationsRead } from './adminNotificationsApi';
import { ADMIN_NOTIFICATIONS_MODULE, getSafeAdminNotificationTarget, normalizeAdminNotificationsResponse } from './adminNotificationsModel';
import { AdminHeader, AdminMessage, AdminModuleGuard, adminPhase3Styles as shared, displayValue } from './AdminPhase3Components';
import { useAdminPermissions } from './AdminPermissionContext';

function formatDate(value) {
  if (!value) return 'Date unavailable';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function AdminNotificationsScreen({ navigation }) {
  const { token, user } = useAuth();
  const permissions = useAdminPermissions();
  const [state, setState] = useState({ notifications: [], loading: true, refreshing: false, error: '' });
  const [updating, setUpdating] = useState('');
  const requestRef = useRef(0);
  const mutationRef = useRef(false);
  const identity = `${user?.id ?? user?.Id ?? ''}:${token || ''}`;

  const load = useCallback(async (refreshing = false) => {
    const requestId = ++requestRef.current;
    setState((current) => ({ ...current, loading: !refreshing, refreshing, error: '' }));
    try {
      const response = await getAdminNotifications(token);
      if (requestRef.current !== requestId) return;
      const normalized = normalizeAdminNotificationsResponse(response);
      if (!normalized.valid) throw new Error('The notification response is unavailable.');
      setState({ notifications: normalized.notifications, loading: false, refreshing: false, error: '' });
    } catch (error) {
      if (requestRef.current === requestId) setState((current) => ({ ...current, loading: false, refreshing: false, error: error?.status === 403 ? 'You do not have permission to view Notifications.' : error.message }));
    }
  }, [token]);

  useEffect(() => { setState({ notifications: [], loading: true, refreshing: false, error: '' }); load(); return () => { requestRef.current += 1; }; }, [identity, load]);

  const openNotification = async (notification) => {
    if (mutationRef.current) return;
    if (!notification.isRead && permissions.canEdit(ADMIN_NOTIFICATIONS_MODULE)) {
      mutationRef.current = true;
      setUpdating(String(notification.id));
      try {
        await markAdminNotificationRead(token, notification.id);
        setState((current) => ({ ...current, notifications: current.notifications.filter((item) => item.id !== notification.id) }));
      } catch (error) {
        setState((current) => ({ ...current, error: error.message || 'Unable to mark this notification as read.' }));
      } finally {
        mutationRef.current = false;
        setUpdating('');
      }
    }
    const target = getSafeAdminNotificationTarget(notification, permissions.canView);
    if (target) navigation.navigate(target);
  };

  const markAll = async () => {
    if (mutationRef.current || !permissions.canEdit(ADMIN_NOTIFICATIONS_MODULE)) return;
    mutationRef.current = true;
    setUpdating('all');
    try {
      await markAllAdminNotificationsRead(token);
      await load();
    } catch (error) {
      setState((current) => ({ ...current, error: error.message || 'Unable to mark notifications as read.' }));
    } finally {
      mutationRef.current = false;
      setUpdating('');
    }
  };

  const markAllButton = permissions.canEdit(ADMIN_NOTIFICATIONS_MODULE) && state.notifications.length ? (
    <TouchableOpacity style={styles.headerAction} onPress={markAll} disabled={Boolean(updating)} accessibilityLabel="Mark all notifications as read">
      <Ionicons name="checkmark-done" size={20} color={colors.primary} />
    </TouchableOpacity>
  ) : null;

  return (
    <AdminModuleGuard moduleName={ADMIN_NOTIFICATIONS_MODULE}>
      <SafeAreaView style={shared.safeArea} edges={['top', 'bottom']}>
        <AdminHeader navigation={navigation} title="Notifications" subtitle={`${state.notifications.length} unread`} right={markAllButton} />
        <FlatList
          data={state.notifications}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={shared.content}
          refreshControl={<RefreshControl refreshing={state.refreshing} onRefresh={() => load(true)} colors={[colors.primary]} />}
          renderItem={({ item }) => (
            <TouchableOpacity style={[shared.card, !item.isRead && styles.unreadCard]} onPress={() => openNotification(item)} disabled={updating === String(item.id)}>
              <View style={shared.cardRow}><View style={styles.icon}><Ionicons name="notifications-outline" size={19} color={colors.primary} /></View><Text style={shared.cardTitle}>{item.title}</Text>{!item.isRead ? <View style={styles.dot} /> : null}</View>
              <Text style={shared.value}>{displayValue(item.message)}</Text>
              <Text style={shared.cardMeta}>{updating === String(item.id) ? 'Updating...' : formatDate(item.createdAt)}</Text>
            </TouchableOpacity>
          )}
          ListEmptyComponent={state.loading ? <AdminMessage loading title="Loading notifications..." /> : <AdminMessage icon={state.error ? 'alert-circle-outline' : 'notifications-off-outline'} title={state.error ? 'Unable to load notifications' : 'You are all caught up'} message={state.error || 'There are no unread Admin notifications.'} onRetry={state.error ? load : undefined} />}
        />
      </SafeAreaView>
    </AdminModuleGuard>
  );
}

const styles = StyleSheet.create({
  headerAction: { width: sizes.minTouchTarget, height: sizes.minTouchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primaryTint },
  unreadCard: { borderColor: colors.primary }, icon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primaryTint }, dot: { width: 9, height: 9, borderRadius: radii.pill, backgroundColor: colors.primary },
});
