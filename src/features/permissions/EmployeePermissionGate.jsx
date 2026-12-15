import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors, fontSizes, fontWeights, radii, spacing } from '../../theme';
import { useEmployeePermissions } from './EmployeePermissionContext';

export default function EmployeePermissionGate({ moduleName, children }) {
  const { canView, error, isLoading, refreshPermissions } = useEmployeePermissions();

  if (isLoading) {
    return (
      <View style={styles.container} accessibilityRole="progressbar">
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.message}>Checking access...</Text>
      </View>
    );
  }

  if (!canView(moduleName)) {
    return (
      <View style={styles.container}>
        <View style={styles.icon}>
          <Ionicons name="lock-closed-outline" size={25} color={colors.primary} />
        </View>
        <Text style={styles.title}>Access unavailable</Text>
        <Text style={styles.message}>You don’t have permission to access this module.</Text>
        {error ? (
          <TouchableOpacity style={styles.retryButton} onPress={refreshPermissions}>
            <Ionicons name="refresh" size={16} color={colors.primary} />
            <Text style={styles.retryText}>Retry permissions</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  return children;
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.screen, backgroundColor: colors.navigation.screenBackground },
  icon: { width: 48, height: 48, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryTint },
  title: { color: colors.textPrimary, fontSize: fontSizes.headerTitle, fontWeight: fontWeights.bold, textAlign: 'center' },
  message: { maxWidth: 320, color: colors.textSecondary, fontSize: fontSizes.body, lineHeight: 20, textAlign: 'center' },
  retryButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md, paddingHorizontal: spacing.xl, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  retryText: { color: colors.primary, fontSize: fontSizes.body, fontWeight: fontWeights.bold },
});
