import React from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors, fontSizes, fontWeights, radii, shadows, sizes, spacing } from '../../theme';

export function AdminScreenHeader({ navigation, title, subtitle, icon, right }) {
  return (
    <View style={styles.header}>
      <TouchableOpacity
        style={styles.iconButton}
        onPress={() => navigation.goBack()}
        accessibilityRole="button"
        accessibilityLabel="Go back"
      >
        <Ionicons name="arrow-back" size={21} color={colors.textPrimary} />
      </TouchableOpacity>
      {icon ? <View style={styles.headerModuleIcon}><Ionicons name={icon} size={19} color={colors.primary} /></View> : null}
      <View style={styles.headerCopy}>
        <Text style={styles.headerTitle} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text style={styles.headerSubtitle} numberOfLines={2}>{subtitle}</Text> : null}
      </View>
      {right || <View style={styles.headerPlaceholder} />}
    </View>
  );
}

export function AdminSectionHeader({ title, subtitle, icon, right }) {
  return (
    <View style={styles.sectionHeader}>
      {icon ? <View style={styles.sectionIcon}><Ionicons name={icon} size={18} color={colors.primary} /></View> : null}
      <View style={styles.sectionCopy}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

export function AdminSearchField({ value, onChangeText, placeholder = 'Search' }) {
  return (
    <View style={styles.searchField}>
      <Ionicons name="search" size={18} color={colors.textMuted} />
      <TextInput
        style={styles.searchInput}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.placeholder}
        returnKeyType="search"
        accessibilityLabel={placeholder}
      />
      {value ? (
        <TouchableOpacity
          style={styles.clearButton}
          onPress={() => onChangeText('')}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
        >
          <Ionicons name="close-circle" size={19} color={colors.textMuted} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function AdminFilterChips({ options, value, onChange, accessibilityLabel = 'Filters' }) {
  return (
    <View style={styles.filterRow} accessibilityLabel={accessibilityLabel}>
      {options.map((option) => (
        <TouchableOpacity
          key={option}
          style={[styles.filterChip, value === option && styles.filterChipActive]}
          onPress={() => onChange(option)}
          accessibilityRole="button"
          accessibilityState={{ selected: value === option }}
        >
          <Text style={[styles.filterText, value === option && styles.filterTextActive]}>{option}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

export function AdminStatusBadge({ label, tone = 'neutral' }) {
  return <Text style={[styles.badge, styles[`badge_${tone}`] || styles.badge_neutral]} numberOfLines={1}>{label || 'Unavailable'}</Text>;
}

export function AdminReadOnlyBadge() {
  return (
    <View style={styles.readOnlyBadge} accessible accessibilityLabel="View only">
      <Ionicons name="eye-outline" size={13} color={colors.primary} />
      <Text style={styles.readOnlyText}>View only</Text>
    </View>
  );
}

export function AdminStatePanel({ loading, icon = 'information-circle-outline', title, message, actionLabel = 'Retry', onAction, tone = 'neutral' }) {
  const danger = tone === 'error';
  return (
    <View style={[styles.statePanel, danger && styles.statePanelError]} accessibilityLiveRegion="polite">
      {loading ? <ActivityIndicator color={colors.primary} /> : <View style={[styles.stateIcon, danger && styles.stateIconError]}><Ionicons name={icon} size={22} color={danger ? colors.error : colors.primary} /></View>}
      <Text style={styles.stateTitle}>{title}</Text>
      {message ? <Text style={styles.stateMessage}>{message}</Text> : null}
      {onAction ? (
        <TouchableOpacity style={styles.stateAction} onPress={onAction} accessibilityRole="button">
          <Ionicons name="refresh" size={16} color={colors.primary} />
          <Text style={styles.stateActionText}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function AdminPagination({ page, totalPages, onChange }) {
  if (totalPages <= 1) return null;
  return (
    <View style={styles.pagination}>
      <TouchableOpacity style={[styles.pageButton, page <= 1 && styles.disabled]} disabled={page <= 1} onPress={() => onChange(page - 1)} accessibilityLabel="Previous page">
        <Ionicons name="chevron-back" size={18} color={colors.primary} />
      </TouchableOpacity>
      <Text style={styles.pageText}>Page {page} of {totalPages}</Text>
      <TouchableOpacity style={[styles.pageButton, page >= totalPages && styles.disabled]} disabled={page >= totalPages} onPress={() => onChange(page + 1)} accessibilityLabel="Next page">
        <Ionicons name="chevron-forward" size={18} color={colors.primary} />
      </TouchableOpacity>
    </View>
  );
}

export function AdminDetailSheet({ visible, title, subtitle, onClose, children }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.sheetBackdrop}>
        <KeyboardAvoidingView style={styles.sheet} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.sheetHandle} />
          <View style={styles.sheetHeader}>
            <View style={styles.sheetCopy}>
              <Text style={styles.sheetTitle} numberOfLines={2}>{title}</Text>
              {subtitle ? <Text style={styles.sheetSubtitle}>{subtitle}</Text> : null}
            </View>
            <TouchableOpacity style={styles.iconButton} onPress={onClose} accessibilityLabel="Close details">
              <Ionicons name="close" size={21} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.sheetContent} showsVerticalScrollIndicator={false}>{children}</ScrollView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

export const adminUiStyles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.navigation.screenBackground },
  listContent: { flexGrow: 1, padding: spacing.screen, paddingBottom: spacing.xxxl * 3, gap: spacing.lg },
  card: { padding: spacing.xl, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.subtle },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  cardTitle: { flex: 1, minWidth: 0, color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: fontWeights.extraBold },
  cardMeta: { marginTop: spacing.xs, color: colors.textSecondary, fontSize: fontSizes.md, lineHeight: 18 },
});

const styles = StyleSheet.create({
  header: { minHeight: sizes.headerHeight, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.screen, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surface },
  iconButton: { width: sizes.minTouchTarget, height: sizes.minTouchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primaryTintSoft, borderWidth: 1, borderColor: colors.border },
  headerModuleIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primaryTint },
  headerPlaceholder: { width: sizes.minTouchTarget },
  headerCopy: { flex: 1, minWidth: 0 },
  headerTitle: { color: colors.textPrimary, fontSize: fontSizes.headerTitle, fontWeight: fontWeights.extraBold },
  headerSubtitle: { marginTop: spacing.xs, color: colors.textSecondary, fontSize: fontSizes.sm, lineHeight: 16 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  sectionIcon: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primaryTint },
  sectionCopy: { flex: 1, minWidth: 0 },
  sectionTitle: { color: colors.textPrimary, fontSize: fontSizes.headerTitle, fontWeight: fontWeights.extraBold },
  sectionSubtitle: { marginTop: spacing.xs, color: colors.textSecondary, fontSize: fontSizes.sm, lineHeight: 17 },
  searchField: { minHeight: sizes.inputHeightSmall, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, borderRadius: radii.md, borderWidth: 1, borderColor: colors.inputBorder, backgroundColor: colors.surface },
  searchInput: { flex: 1, minWidth: 0, color: colors.textPrimary, fontSize: fontSizes.body, paddingVertical: spacing.md },
  clearButton: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  filterChip: { minHeight: 38, justifyContent: 'center', paddingHorizontal: spacing.lg, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  filterChipActive: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  filterText: { color: colors.textSecondary, fontSize: fontSizes.md, fontWeight: fontWeights.semibold },
  filterTextActive: { color: colors.primary, fontWeight: fontWeights.extraBold },
  badge: { maxWidth: 140, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radii.pill, overflow: 'hidden', fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  badge_neutral: { color: colors.textSecondary, backgroundColor: colors.mutedBackground },
  badge_success: { color: colors.success, backgroundColor: colors.successBackground },
  badge_danger: { color: colors.error, backgroundColor: colors.dangerBackground },
  badge_warning: { color: colors.warning, backgroundColor: colors.warningBackground },
  readOnlyBadge: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-start', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radii.pill, backgroundColor: colors.primaryTintSoft },
  readOnlyText: { color: colors.primary, fontSize: fontSizes.xs, fontWeight: fontWeights.extraBold },
  statePanel: { minHeight: 150, alignItems: 'center', justifyContent: 'center', padding: spacing.xxl, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, borderStyle: 'dashed', backgroundColor: colors.mutedBackground },
  statePanelError: { borderColor: colors.dangerBorder, backgroundColor: colors.dangerBackground },
  stateIcon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primaryTint },
  stateIconError: { backgroundColor: colors.dangerBorder },
  stateTitle: { marginTop: spacing.md, color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: fontWeights.extraBold, textAlign: 'center' },
  stateMessage: { marginTop: spacing.sm, color: colors.textSecondary, fontSize: fontSizes.md, lineHeight: 18, textAlign: 'center' },
  stateAction: { minHeight: sizes.minTouchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.lg, paddingHorizontal: spacing.xl, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  stateActionText: { color: colors.primary, fontSize: fontSizes.base, fontWeight: fontWeights.bold },
  pagination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xl, paddingVertical: spacing.lg },
  pageButton: { width: sizes.minTouchTarget, height: sizes.minTouchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  pageText: { color: colors.textSecondary, fontSize: fontSizes.md, fontWeight: fontWeights.semibold },
  disabled: { opacity: 0.42 },
  sheetBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay },
  sheet: { maxHeight: '88%', borderTopLeftRadius: radii.xl, borderTopRightRadius: radii.xl, backgroundColor: colors.surface, ...shadows.modal },
  sheetHandle: { alignSelf: 'center', width: 42, height: 4, marginTop: spacing.md, borderRadius: radii.pill, backgroundColor: colors.disabled },
  sheetHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, padding: spacing.xxl, borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  sheetCopy: { flex: 1, minWidth: 0 },
  sheetTitle: { color: colors.textPrimary, fontSize: fontSizes.headerTitle, fontWeight: fontWeights.extraBold },
  sheetSubtitle: { marginTop: spacing.xs, color: colors.textSecondary, fontSize: fontSizes.sm },
  sheetContent: { padding: spacing.xxl, paddingBottom: spacing.xxxl * 2 },
});
