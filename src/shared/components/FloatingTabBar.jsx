import React, { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  NativeModules,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ROUTES, VISIBLE_TAB_ROUTES } from '../../app/navigation/routeNames';
import { useKeyboardTabBarGuard } from '../keyboard/KeyboardTabBarGuard';
import { colors, fontSizes, fontWeights, radii, shadows, sizes, spacing } from '../../theme';
import { useEmployeePermissions } from '../../features/permissions/EmployeePermissionContext';
import { getEmployeeRouteModule } from '../../features/permissions/employeePermissionPolicy';

const TAB_ICONS = {
  [ROUTES.DASHBOARD]: ['grid-outline', 'grid'],
  [ROUTES.MY_ATTENDANCE]: ['calendar-outline', 'calendar'],
  [ROUTES.EMPLOYEE_LEAVES]: ['document-text-outline', 'document-text'],
  [ROUTES.PROFILE]: ['person-outline', 'person'],
};

function hasNativeExpoView(moduleName, viewName) {
  if (Platform.OS === 'web') return true;
  try {
    const viewManagersMetadata = NativeModules.NativeUnimoduleProxy?.viewManagersMetadata;
    if (!viewManagersMetadata?.[moduleName]) {
      return false;
    }
    if (globalThis.expo?.getViewConfig) {
      return Boolean(globalThis.expo.getViewConfig(moduleName, viewName));
    }
    return true;
  } catch {
    return false;
  }
}

function getGlassViewComponent() {
  if (Platform.OS !== 'ios' || !hasNativeExpoView('ExpoGlassEffect', 'GlassView')) {
    return null;
  }
  try {
    const {
      GlassView,
      isGlassEffectAPIAvailable,
      isLiquidGlassAvailable,
    } = require('expo-glass-effect');
    if (isLiquidGlassAvailable?.() && isGlassEffectAPIAvailable?.()) {
      return GlassView || null;
    }
    return null;
  } catch {
    return null;
  }
}

function getBlurViewComponent() {
  if (!hasNativeExpoView('ExpoBlurView')) {
    return null;
  }
  try {
    return require('expo-blur').BlurView || null;
  } catch {
    return null;
  }
}

export default function FloatingTabBar({ state, descriptors, navigation }) {
  const insets = useSafeAreaInsets();
  const { shouldHideFloatingTabBar } = useKeyboardTabBarGuard();
  const [reduceTransparency, setReduceTransparency] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'ios') return undefined;

    let mounted = true;
    AccessibilityInfo.isReduceTransparencyEnabled?.()
      .then((enabled) => {
        if (mounted) {
          setReduceTransparency(Boolean(enabled));
        }
      })
      .catch(() => {});

    const subscription = AccessibilityInfo.addEventListener?.(
      'reduceTransparencyChanged',
      (enabled) => {
        setReduceTransparency(Boolean(enabled));
      }
    );

    return () => {
      mounted = false;
      subscription?.remove?.();
    };
  }, []);
  const { canView } = useEmployeePermissions();

  const activeRouteName = state.routes[state.index]?.name;
  const visibleRoutes = state.routes.filter((route) => {
    if (!VISIBLE_TAB_ROUTES.includes(route.name)) return false;
    const moduleName = getEmployeeRouteModule(route.name);
    return !moduleName || canView(moduleName);
  });
  const GlassView = !reduceTransparency ? getGlassViewComponent() : null;
  const BlurView = !reduceTransparency && !GlassView ? getBlurViewComponent() : null;
  const useSolidSurface = reduceTransparency || (!GlassView && !BlurView);

  if (shouldHideFloatingTabBar) {
    return null;
  }

  const tabItems = visibleRoutes.map((route) => {
    const options = descriptors[route.key].options;
    const label = options.tabBarLabel || options.title || route.name;
    const isFocused = activeRouteName === route.name;
    const [inactiveIcon, activeIcon] = TAB_ICONS[route.name] || ['ellipse-outline', 'ellipse'];

    const onPress = () => {
      const event = navigation.emit({
        type: 'tabPress',
        target: route.key,
        canPreventDefault: true,
      });

      if (!isFocused && !event.defaultPrevented) {
        navigation.navigate(route.name);
      }
    };

    return (
      <TouchableOpacity
        key={route.key}
        style={[
          styles.item,
          isFocused && (useSolidSurface ? styles.itemActiveSolid : styles.itemActiveGlass),
        ]}
        onPress={onPress}
        activeOpacity={0.78}
        accessibilityRole="tab"
        accessibilityState={isFocused ? { selected: true } : {}}
        accessibilityLabel={options.tabBarAccessibilityLabel || `${label} tab`}
      >
        <View style={styles.iconWrap}>
          <Ionicons
            name={isFocused ? activeIcon : inactiveIcon}
            size={21}
            color={isFocused ? colors.navigation.tabActiveIcon : colors.navigation.tabInactiveIcon}
          />
        </View>
        <Text style={[styles.label, isFocused && styles.labelActive]} numberOfLines={1}>
          {label}
        </Text>
      </TouchableOpacity>
    );
  });

  const renderSurface = () => {
    if (useSolidSurface) {
      return <View style={[styles.surfaceBase, styles.solidContainer]}>{tabItems}</View>;
    }

    if (GlassView) {
      return (
        <GlassView
          style={[styles.surfaceBase, styles.glassContainer]}
          glassEffectStyle="regular"
          colorScheme="light"
          isInteractive
        >
          {tabItems}
        </GlassView>
      );
    }

    return (
      <BlurView
        intensity={Platform.OS === 'ios' ? 78 : 85}
        tint={Platform.OS === 'ios' ? 'systemChromeMaterialLight' : 'light'}
        experimentalBlurMethod={Platform.OS === 'android' ? 'dimezisBlurView' : 'none'}
        style={[styles.surfaceBase, styles.blurContainer]}
      >
        {tabItems}
      </BlurView>
    );
  };

  return (
    <View
      style={[
        styles.wrapper,
        { paddingBottom: Math.max(insets.bottom, spacing.tabBottomOffset) + spacing.xs },
      ]}
      pointerEvents="box-none"
    >
      <View style={styles.shadowContainer}>{renderSurface()}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.tabHorizontalMargin,
  },
  shadowContainer: {
    borderRadius: radii.pill,
    ...shadows.card,
  },
  surfaceBase: {
    minHeight: sizes.floatingTabHeight,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs + 1,
    overflow: 'hidden',
  },
  glassContainer: {
    backgroundColor: 'transparent',
  },
  blurContainer: {
    backgroundColor: colors.navigation.tabGlassFallbackSurface,
    borderWidth: 1,
    borderColor: colors.navigation.tabGlassBorder,
  },
  solidContainer: {
    backgroundColor: colors.navigation.tabSurface,
    borderWidth: 1,
    borderColor: colors.navigation.tabBorder,
  },
  item: {
    flex: 1,
    minHeight: 54,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  itemActiveGlass: {
    backgroundColor: colors.navigation.tabGlassActiveBackground,
  },
  itemActiveSolid: {
    backgroundColor: colors.navigation.tabActiveBackground,
    borderWidth: 1,
    borderColor: colors.navigation.tabBorder,
  },
  iconWrap: {
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    marginTop: 3,
    color: colors.navigation.tabInactiveText,
    fontSize: fontSizes.tabLabel,
    fontWeight: fontWeights.semibold,
  },
  labelActive: {
    color: colors.navigation.tabActiveText,
    fontWeight: fontWeights.bold,
  },
});
