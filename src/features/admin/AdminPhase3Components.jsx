import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors, fontSizes, fontWeights, radii, shadows, sizes, spacing } from '../../theme';
import { useAdminPermissions } from './AdminPermissionContext';

export function AdminModuleGuard({ moduleName, children }) {
  const { canView, isLoading } = useAdminPermissions();
  if (isLoading) return <AdminMessage loading title="Checking access..." />;
  if (!canView(moduleName)) {
    return <AdminMessage icon="lock-closed-outline" title="Access unavailable" message={`You do not have permission to view ${moduleName}.`} />;
  }
  return children;
}

export function AdminHeader({ navigation, title, subtitle, right }) {
  return (
    <View style={styles.header}>
      <TouchableOpacity style={styles.iconButton} onPress={() => navigation.goBack()} accessibilityLabel="Go back">
        <Ionicons name="arrow-back" size={21} color={colors.textHeading} />
      </TouchableOpacity>
      <View style={styles.headerCopy}>
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text style={styles.subtitle} numberOfLines={2}>{subtitle}</Text> : null}
      </View>
      {right || <View style={styles.iconButtonPlaceholder} />}
    </View>
  );
}

export function AdminMessage({ loading, icon = 'information-circle-outline', title, message, onRetry }) {
  return (
    <View style={styles.message}>
      {loading ? <ActivityIndicator color={colors.primary} /> : <Ionicons name={icon} size={25} color={colors.primary} />}
      <Text style={styles.messageTitle}>{title}</Text>
      {message ? <Text style={styles.messageText}>{message}</Text> : null}
      {onRetry ? (
        <TouchableOpacity style={styles.retry} onPress={onRetry} accessibilityRole="button">
          <Ionicons name="refresh" size={16} color={colors.primary} />
          <Text style={styles.retryText}>Retry</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function AdminBadge({ label, tone = 'neutral' }) {
  const toneStyle = tone === 'success' ? styles.badgeSuccess : tone === 'danger' ? styles.badgeDanger : tone === 'warning' ? styles.badgeWarning : styles.badgeNeutral;
  return <Text style={[styles.badge, toneStyle]} numberOfLines={1}>{label || 'Unavailable'}</Text>;
}

export function getStatusTone(value) {
  const status = String(value || '').toLowerCase();
  if (status.includes('approve') || status === 'active' || status === 'present') return 'success';
  if (status.includes('reject') || status === 'inactive' || status === 'absent') return 'danger';
  if (status.includes('pending') || status === 'late') return 'warning';
  return 'neutral';
}

export function displayValue(value) {
  return String(value || '').trim() || 'Unavailable';
}

export const adminPhase3Styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.screen, paddingBottom: spacing.xxxl * 2, gap: spacing.lg },
  input: { minHeight: sizes.minTouchTarget, paddingHorizontal: spacing.lg, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, color: colors.textPrimary, backgroundColor: colors.surface, fontSize: fontSizes.base },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  filterButton: { minHeight: 38, justifyContent: 'center', paddingHorizontal: spacing.lg, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  filterButtonActive: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  filterText: { color: colors.textSecondary, fontSize: fontSizes.md, fontWeight: fontWeights.semibold },
  filterTextActive: { color: colors.primary },
  card: { padding: spacing.xl, borderRadius: radii.md, borderWidth: 1, borderColor: colors.borderSoft, backgroundColor: colors.surface, ...shadows.subtle },
  cardTitle: { flex: 1, color: colors.textHeading, fontSize: fontSizes.body, fontWeight: fontWeights.extraBold },
  cardMeta: { marginTop: spacing.xs, color: colors.textSecondary, fontSize: fontSizes.md, lineHeight: 18 },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  label: { color: colors.textSecondary, fontSize: fontSizes.sm, fontWeight: fontWeights.bold, textTransform: 'uppercase' },
  value: { marginTop: spacing.xs, color: colors.textPrimary, fontSize: fontSizes.base, lineHeight: 20 },
  sectionTitle: { color: colors.textHeading, fontSize: fontSizes.headerTitle, fontWeight: fontWeights.extraBold },
  actions: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg },
  action: { flex: 1, minHeight: sizes.minTouchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radii.md, backgroundColor: colors.primary },
  actionDanger: { backgroundColor: colors.error },
  actionDisabled: { opacity: 0.45 },
  actionText: { color: colors.white, fontSize: fontSizes.base, fontWeight: fontWeights.bold },
  pagination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.md },
  pageText: { color: colors.textSecondary, fontSize: fontSizes.md, fontWeight: fontWeights.semibold },
});

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.screen, paddingVertical: spacing.lg, borderBottomWidth: 1, borderBottomColor: colors.divider, backgroundColor: colors.surface },
  iconButton: { width: sizes.minTouchTarget, height: sizes.minTouchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primaryTint },
  iconButtonPlaceholder: { width: sizes.minTouchTarget },
  headerCopy: { flex: 1, minWidth: 0 },
  title: { color: colors.textHeading, fontSize: fontSizes.headerTitle, fontWeight: fontWeights.extraBold },
  subtitle: { marginTop: spacing.xs, color: colors.textSecondary, fontSize: fontSizes.sm, lineHeight: 16 },
  message: { minHeight: 170, alignItems: 'center', justifyContent: 'center', padding: spacing.xxl, backgroundColor: colors.surface },
  messageTitle: { marginTop: spacing.md, color: colors.textHeading, fontSize: fontSizes.body, fontWeight: fontWeights.bold, textAlign: 'center' },
  messageText: { marginTop: spacing.sm, color: colors.textSecondary, fontSize: fontSizes.md, lineHeight: 18, textAlign: 'center' },
  retry: { minHeight: sizes.minTouchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.lg, paddingHorizontal: spacing.xl, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border },
  retryText: { color: colors.primary, fontWeight: fontWeights.bold },
  badge: { maxWidth: 130, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radii.pill, overflow: 'hidden', fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  badgeNeutral: { color: colors.textSecondary, backgroundColor: colors.mutedBackground },
  badgeSuccess: { color: colors.success, backgroundColor: colors.successBackground },
  badgeDanger: { color: colors.error, backgroundColor: colors.dangerBackground },
  badgeWarning: { color: colors.warning, backgroundColor: colors.warningBackground },
});
