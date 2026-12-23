import React from 'react';
import { StyleSheet } from 'react-native';

import { colors, fontSizes, fontWeights, radii, shadows, sizes, spacing } from '../../theme';
import { useAdminPermissions } from './AdminPermissionContext';
import {
  AdminScreenHeader,
  AdminStatePanel,
  AdminStatusBadge,
} from './AdminUI';

export function AdminModuleGuard({ moduleName, children }) {
  const { canView, isLoading } = useAdminPermissions();
  if (isLoading) return <AdminMessage loading title="Checking access..." />;
  if (!canView(moduleName)) {
    return <AdminMessage icon="lock-closed-outline" title="Access unavailable" message={`You do not have permission to view ${moduleName}.`} />;
  }
  return children;
}

export function AdminHeader({ navigation, title, subtitle, icon, right }) {
  return <AdminScreenHeader navigation={navigation} title={title} subtitle={subtitle} icon={icon} right={right} />;
}

export function AdminMessage({ loading, icon = 'information-circle-outline', title, message, onRetry }) {
  return <AdminStatePanel loading={loading} icon={icon} title={title} message={message} onAction={onRetry} tone={icon === 'alert-circle-outline' ? 'error' : 'neutral'} />;
}

export function AdminBadge({ label, tone = 'neutral' }) {
  return <AdminStatusBadge label={label} tone={tone} />;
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
