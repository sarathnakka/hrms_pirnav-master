import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ROUTES } from '../../app/navigation/routeNames';
import {
  colors,
  fontSizes,
  fontWeights,
  radii,
  shadows,
  sizes,
  spacing,
} from '../../theme';
import { ACCOUNT_TYPES } from '../auth/accountTypes';
import { useAuth } from '../auth/AuthContext';
import {
  getAdminAttendanceOverview,
  getAdminDashboardOverview,
  getAdminUpcomingBirthdays,
} from './adminDashboardApi';
import {
  claimAdminDashboardRequest,
  createAdminDashboardSessionKey,
  getAdminDashboardIdentity,
  hasOrganizationDashboardScope,
  invalidateAdminDashboardRequests,
  isCurrentAdminDashboardRequest,
  releaseAdminDashboardRequest,
} from './adminDashboardLifecycle';
import {
  calculatePresentPercentage,
  formatAuthoritativeDate,
  isDashboardSnapshotUseful,
  mergeAdminDashboardSettledResults,
  normalizeAdminAttendanceResponse,
  normalizeAdminBirthdaysResponse,
  normalizeAdminDashboardResponse,
} from './adminDashboardModel';
import { useAdminPermissions } from './AdminPermissionContext';
import { filterSafeAdminModules } from './adminPhase6Policy';
import { AdminReadOnlyBadge, AdminSearchField } from './AdminUI';
import { buildAuthorizedModuleSections } from './adminUiModel';

const INITIAL_DATA = Object.freeze({
  overview: null,
  attendance: null,
  birthdays: null,
});

const INITIAL_LOADING = Object.freeze({
  overview: false,
  attendance: false,
  birthdays: false,
  refreshing: false,
});

const INITIAL_ERRORS = Object.freeze({
  overview: '',
  attendance: '',
  birthdays: '',
});

function textValue(source, ...keys) {
  for (const key of keys) {
    const candidate = source?.[key];
    if (candidate !== null && candidate !== undefined && String(candidate).trim()) {
      return String(candidate).trim();
    }
  }
  return '';
}

function getGreeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatMetric(value, suffix = '') {
  return Number.isFinite(value) ? `${value}${suffix}` : '—';
}

function requestError(error, fallback) {
  if (error?.code === 'NETWORK_ERROR') {
    return 'You appear to be offline. Check your connection and try again.';
  }
  return error?.message || fallback;
}

function createInitialState() {
  return {
    data: { ...INITIAL_DATA },
    loading: {
      ...INITIAL_LOADING,
      overview: true,
      attendance: true,
      birthdays: true,
    },
    errors: { ...INITIAL_ERRORS },
    hasLoaded: false,
  };
}

function SectionHeader({ title, subtitle, icon }) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionIcon}>
        <Ionicons name={icon} size={18} color={colors.primary} />
      </View>
      <View style={styles.sectionHeadingCopy}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
      </View>
    </View>
  );
}

function SectionMessage({ icon, title, message, actionLabel, onAction, tone = 'neutral' }) {
  const error = tone === 'error';
  return (
    <View style={[styles.messagePanel, error && styles.errorPanel]}>
      <Ionicons
        name={icon}
        size={24}
        color={error ? colors.error : colors.textSecondary}
      />
      <Text style={styles.messageTitle}>{title}</Text>
      <Text style={styles.messageCopy}>{message}</Text>
      {actionLabel && onAction ? (
        <TouchableOpacity
          style={styles.secondaryButton}
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
        >
          <Ionicons name="refresh" size={16} color={colors.primary} />
          <Text style={styles.secondaryButtonText}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

function DashboardSkeleton() {
  return (
    <View accessibilityLabel="Loading Admin dashboard" accessibilityRole="progressbar">
      <View style={styles.skeletonHero} />
      <View style={styles.skeletonGrid}>
        {[0, 1, 2, 3].map((item) => <View key={item} style={styles.skeletonMetric} />)}
      </View>
      <View style={styles.skeletonSection} />
      <View style={styles.skeletonSection} />
    </View>
  );
}

function MetricCard({ label, value, icon, tone = 'primary' }) {
  const toneStyle = {
    success: { background: colors.successBackground, foreground: colors.success },
    warning: { background: colors.warningBackground, foreground: colors.warning },
    danger: { background: colors.dangerBackground, foreground: colors.error },
    primary: { background: colors.primaryTint, foreground: colors.primary },
  }[tone];

  return (
    <View style={styles.metricCard} accessible accessibilityLabel={`${label}: ${value}`}>
      <View style={[styles.metricIcon, { backgroundColor: toneStyle.background }]}>
        <Ionicons name={icon} size={19} color={toneStyle.foreground} />
      </View>
      <Text style={styles.metricValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      <Text style={styles.metricLabel} numberOfLines={2}>{label}</Text>
    </View>
  );
}

function AttendanceItem({ label, value, color, background }) {
  return (
    <View style={[styles.attendanceItem, { backgroundColor: background }]}>
      <Text style={[styles.attendanceValue, { color }]}>{formatMetric(value)}</Text>
      <Text style={styles.attendanceLabel}>{label}</Text>
    </View>
  );
}

function ModuleRow({ module, onPress }) {
  const Container = onPress ? TouchableOpacity : View;
  return (
    <Container
      style={styles.moduleRow}
      onPress={onPress}
      accessible
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={onPress ? `Open ${module.label}` : `${module.label}. Coming later.`}
    >
      <View style={styles.moduleIcon}>
        <Ionicons name={module.icon} size={19} color={colors.primary} />
      </View>
      <View style={styles.moduleCopy}>
        <Text style={styles.moduleName} numberOfLines={1}>{module.label}</Text>
        <Text style={styles.moduleSubtitle} numberOfLines={1}>{module.subtitle}</Text>
      </View>
      {onPress && module.readOnly ? <AdminReadOnlyBadge /> : null}
      {onPress ? (
        <Ionicons name="chevron-forward" size={20} color={colors.primary} />
      ) : (
        <View style={styles.comingSoonBadge}>
          <Text style={styles.comingSoonText}>Coming later</Text>
        </View>
      )}
    </Container>
  );
}

const IMPLEMENTED_ADMIN_MODULE_ROUTES = Object.freeze({
  Roles: ROUTES.ADMIN_ROLES,
  'Screen Permissions': ROUTES.ADMIN_PERMISSION_ROLES,
  Employees: ROUTES.ADMIN_EMPLOYEES,
  Attendance: ROUTES.ADMIN_ATTENDANCE,
  'Leave Management': ROUTES.ADMIN_LEAVE,
  Notifications: ROUTES.ADMIN_NOTIFICATIONS,
  Departments: ROUTES.ADMIN_DEPARTMENTS,
  Teams: ROUTES.ADMIN_TEAMS,
  Holidays: ROUTES.ADMIN_HOLIDAYS,
  Clients: ROUTES.ADMIN_CLIENTS,
  Projects: ROUTES.ADMIN_PROJECTS,
  Assets: ROUTES.ADMIN_ASSETS,
  'All Tickets': ROUTES.ADMIN_TICKETS,
  'Onboarding List': ROUTES.ADMIN_ONBOARDING,
  Payroll: ROUTES.ADMIN_PAYROLL,
  'Face Identity': ROUTES.ADMIN_FACE_IDENTITY,
  'Audit Logs': ROUTES.ADMIN_AUDIT_LOGS,
});

export default function AdminDashboardScreen({ navigation }) {
  const { accountType, user, token, logout } = useAuth();
  const {
    viewableModules,
    isLoading: permissionsLoading,
    error: permissionsError,
    refreshPermissions,
  } = useAdminPermissions();
  const [state, setState] = useState(createInitialState);
  const [moduleQuery, setModuleQuery] = useState('');
  const [expandedGroups, setExpandedGroups] = useState(() => new Set(['people']));
  const mountedRef = useRef(true);
  const controllerRef = useRef(null);
  const inFlightRef = useRef(null);
  const requestIdRef = useRef(0);

  const identity = useMemo(
    () => getAdminDashboardIdentity(accountType, token, user),
    [accountType, token, user]
  );
  const safeViewableModules = useMemo(
    () => filterSafeAdminModules(viewableModules),
    [viewableModules]
  );
  const moduleSections = useMemo(
    () => buildAuthorizedModuleSections(safeViewableModules, moduleQuery),
    [moduleQuery, safeViewableModules]
  );
  const sessionKey = useMemo(
    () => createAdminDashboardSessionKey(accountType, token, user),
    [accountType, token, user]
  );
  const sessionKeyRef = useRef(sessionKey);
  sessionKeyRef.current = sessionKey;

  const hasOrganizationScope = hasOrganizationDashboardScope(identity);
  const name = textValue(user, 'fullName', 'FullName') || 'Admin';
  const organization = textValue(user, 'organizationName', 'OrganizationName');
  const email = textValue(user, 'email', 'Email');

  const loadDashboard = useCallback(async ({ scope = 'all', refresh = false } = {}) => {
    const activeSessionKey = createAdminDashboardSessionKey(accountType, token, user);
    const activeIdentity = getAdminDashboardIdentity(accountType, token, user);
    if (!activeIdentity || accountType !== ACCOUNT_TYPES.ADMIN) return false;

    const request = claimAdminDashboardRequest(inFlightRef, requestIdRef, activeSessionKey);
    if (!request) return false;

    const controller = new AbortController();
    controllerRef.current = controller;
    const loadOverview = (scope === 'all' || scope === 'overview') &&
      hasOrganizationDashboardScope(activeIdentity);
    const loadAttendance = scope === 'all' || scope === 'attendance';
    const loadBirthdays = scope === 'all' || scope === 'birthdays';

    setState((current) => ({
      ...current,
      loading: {
        ...current.loading,
        overview: loadOverview,
        attendance: loadAttendance,
        birthdays: loadBirthdays,
        refreshing: refresh,
      },
      errors: {
        ...current.errors,
        ...(loadOverview ? { overview: '' } : {}),
        ...(loadAttendance ? { attendance: '' } : {}),
        ...(loadBirthdays ? { birthdays: '' } : {}),
        ...(!hasOrganizationDashboardScope(activeIdentity) && scope === 'all'
          ? { overview: 'Organization overview is unavailable for this Admin session.' }
          : {}),
      },
    }));

    const jobs = [];
    if (loadOverview) {
      jobs.push({
        key: 'overview',
        promise: getAdminDashboardOverview(token, { signal: controller.signal }),
        normalize: normalizeAdminDashboardResponse,
        malformedMessage: 'The server returned an unavailable dashboard response.',
        errorMessage: (error) => requestError(error, 'Unable to load the organization overview.'),
      });
    }
    if (loadAttendance) {
      jobs.push({
        key: 'attendance',
        promise: getAdminAttendanceOverview(token, { signal: controller.signal }),
        normalize: normalizeAdminAttendanceResponse,
        malformedMessage: 'The server returned an unavailable attendance response.',
        errorMessage: (error) => requestError(error, 'Unable to load today\'s attendance.'),
      });
    }
    if (loadBirthdays) {
      jobs.push({
        key: 'birthdays',
        promise: getAdminUpcomingBirthdays(token, { signal: controller.signal }),
        normalize: normalizeAdminBirthdaysResponse,
        malformedMessage: 'The server returned an unavailable birthday response.',
        errorMessage: (error) => requestError(error, 'Unable to load upcoming birthdays.'),
      });
    }

    const results = await Promise.allSettled(jobs.map((job) => job.promise));
    if (
      !mountedRef.current ||
      !isCurrentAdminDashboardRequest(
        inFlightRef,
        requestIdRef,
        request,
        sessionKeyRef.current
      )
    ) {
      return false;
    }

    setState((current) => {
      const merged = mergeAdminDashboardSettledResults(
        current,
        jobs,
        results,
        { preserveFailed: refresh }
      );

      return {
        data: merged.data,
        errors: merged.errors,
        hasLoaded: true,
        loading: { ...INITIAL_LOADING },
      };
    });

    releaseAdminDashboardRequest(inFlightRef, request);
    if (controllerRef.current === controller) controllerRef.current = null;
    return true;
  }, [accountType, token, user]);

  useEffect(() => {
    mountedRef.current = true;
    controllerRef.current?.abort();
    invalidateAdminDashboardRequests(inFlightRef, requestIdRef);
    setState(createInitialState());

    if (sessionKey) loadDashboard();

    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
      invalidateAdminDashboardRequests(inFlightRef, requestIdRef);
    };
  }, [loadDashboard, sessionKey]);

  const handleLogout = useCallback(async () => {
    controllerRef.current?.abort();
    invalidateAdminDashboardRequests(inFlightRef, requestIdRef);
    setState(createInitialState());
    await logout();
  }, [logout]);

  const confirmLogout = useCallback(() => {
    Alert.alert('Sign out?', 'You will need to sign in again to access Admin tools.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: handleLogout },
    ]);
  }, [handleLogout]);

  const toggleModuleGroup = useCallback((groupKey) => {
    setExpandedGroups((current) => {
      const next = new Set(current);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  }, []);

  const overview = state.data.overview;
  const attendance = state.data.attendance;
  const birthdays = state.data.birthdays;
  const attendancePercentage = Number.isFinite(overview?.attendancePercentage)
    ? overview.attendancePercentage
    : calculatePresentPercentage(attendance);
  const activeEmployees = Number.isFinite(overview?.totalEmployees)
    ? overview.totalEmployees
    : attendance?.totalEmployees;
  const usefulData = isDashboardSnapshotUseful(state.data);
  const firstLoad = !state.hasLoaded && (
    state.loading.overview || state.loading.attendance || state.loading.birthdays
  );
  const loadingWithoutData = !usefulData && (
    state.loading.overview || state.loading.attendance || state.loading.birthdays
  );
  const fullFailure = state.hasLoaded && !usefulData && !loadingWithoutData;

  const workforceMetrics = [
    { key: 'employees', label: 'Active employees', value: activeEmployees, icon: 'people', tone: 'primary' },
    ...(hasOrganizationScope ? [
      { key: 'departments', label: 'Departments', value: overview?.totalDepartments, icon: 'business', tone: 'success' },
      { key: 'projects', label: 'Active projects', value: overview?.activeProjects, icon: 'briefcase', tone: 'warning' },
    ] : []),
    { key: 'attendance', label: 'Attendance today', value: attendancePercentage, suffix: '%', icon: 'pulse', tone: 'success' },
  ];

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={(
          <RefreshControl
            refreshing={state.loading.refreshing}
            onRefresh={() => loadDashboard({ refresh: true })}
            colors={[colors.primary]}
            tintColor={colors.primary}
            accessibilityLabel="Refresh Admin dashboard"
          />
        )}
      >
        <View style={styles.headerRow}>
          <View style={styles.headerCopy}>
            <Text style={styles.eyebrow}>ADMIN DASHBOARD</Text>
            <Text style={styles.greeting}>{getGreeting()},</Text>
            <Text style={styles.adminName} numberOfLines={1} adjustsFontSizeToFit>{name}</Text>
            {organization ? (
              <Text style={styles.organization} numberOfLines={2}>{organization}</Text>
            ) : null}
          </View>
          <TouchableOpacity
            style={styles.logoutIcon}
            onPress={confirmLogout}
            accessibilityRole="button"
            accessibilityLabel="Sign out"
          >
            <Ionicons name="log-out-outline" size={21} color={colors.error} />
          </TouchableOpacity>
        </View>

        <View style={styles.accountStrip} accessible accessibilityLabel={`Admin account ${name}`}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{name.charAt(0).toUpperCase()}</Text>
          </View>
          <View style={styles.accountCopy}>
            <Text style={styles.accountLabel}>Verified Admin account</Text>
            {email ? <Text style={styles.accountEmail} numberOfLines={1}>{email}</Text> : null}
          </View>
          <Ionicons name="shield-checkmark" size={22} color={colors.success} />
        </View>

        {firstLoad || loadingWithoutData ? <DashboardSkeleton /> : null}

        {fullFailure ? (
          <SectionMessage
            tone="error"
            icon="cloud-offline-outline"
            title="Unable to load dashboard"
            message="No current dashboard information is available. Check your connection and try again."
            actionLabel="Retry"
            onAction={() => loadDashboard()}
          />
        ) : null}

        {!firstLoad && !loadingWithoutData && !fullFailure ? (
          <>
            <View style={styles.sectionCard}>
              <SectionHeader
                title="Workforce overview"
                subtitle="Current organization summary"
                icon="stats-chart"
              />
              <View style={styles.metricsGrid}>
                {workforceMetrics.map((metric) => (
                  <MetricCard
                    key={metric.key}
                    label={metric.label}
                    value={formatMetric(metric.value, metric.suffix)}
                    icon={metric.icon}
                    tone={metric.tone}
                  />
                ))}
              </View>
              {state.errors.overview ? (
                <SectionMessage
                  tone={hasOrganizationScope ? 'error' : 'neutral'}
                  icon={hasOrganizationScope ? 'alert-circle-outline' : 'information-circle-outline'}
                  title={hasOrganizationScope ? 'Some overview values are unavailable' : 'Limited organization overview'}
                  message={state.errors.overview}
                  actionLabel={hasOrganizationScope ? 'Retry overview' : undefined}
                  onAction={hasOrganizationScope ? () => loadDashboard({ scope: 'overview' }) : undefined}
                />
              ) : null}
            </View>

            <View style={styles.sectionCard}>
              <SectionHeader
                title="Today's attendance"
                subtitle="Live workforce status from the server"
                icon="calendar"
              />
              {state.loading.attendance && !attendance ? (
                <View style={styles.inlineLoading}>
                  <ActivityIndicator color={colors.primary} />
                  <Text style={styles.inlineLoadingText}>Loading attendance...</Text>
                </View>
              ) : attendance ? (
                <View style={styles.attendanceGrid}>
                  <AttendanceItem label="Present" value={attendance.present} color={colors.success} background={colors.successBackground} />
                  <AttendanceItem label="Absent" value={attendance.absent} color={colors.error} background={colors.dangerBackground} />
                  <AttendanceItem label="Late" value={attendance.late} color={colors.warning} background={colors.warningBackground} />
                  <AttendanceItem label="On leave" value={attendance.onLeave} color={colors.primary} background={colors.primaryTint} />
                </View>
              ) : (
                <SectionMessage
                  tone="error"
                  icon="calendar-outline"
                  title="Attendance unavailable"
                  message={state.errors.attendance || 'Today\'s attendance summary is unavailable.'}
                  actionLabel="Retry attendance"
                  onAction={() => loadDashboard({ scope: 'attendance' })}
                />
              )}
              {attendance && state.errors.attendance ? (
                <SectionMessage
                  tone="error"
                  icon="alert-circle-outline"
                  title="Attendance refresh failed"
                  message={state.errors.attendance}
                  actionLabel="Retry attendance"
                  onAction={() => loadDashboard({ scope: 'attendance' })}
                />
              ) : null}
            </View>

            <View style={styles.sectionCard}>
              <SectionHeader title="Upcoming events" subtitle="Birthdays and holidays" icon="gift" />

              <Text style={styles.subsectionTitle}>Birthdays</Text>
              {state.loading.birthdays && !birthdays ? (
                <View style={styles.inlineLoading}>
                  <ActivityIndicator color={colors.primary} />
                  <Text style={styles.inlineLoadingText}>Loading birthdays...</Text>
                </View>
              ) : birthdays?.length ? birthdays.slice(0, 3).map((birthday) => (
                <View key={birthday.id} style={styles.eventRow}>
                  <View style={styles.eventDateIcon}>
                    <Ionicons name="gift-outline" size={18} color={colors.primary} />
                  </View>
                  <View style={styles.eventCopy}>
                    <Text style={styles.eventTitle} numberOfLines={1}>{birthday.employeeName}</Text>
                    <Text style={styles.eventMeta}>{birthday.birthday}</Text>
                  </View>
                  <Text style={styles.daysBadge}>
                    {birthday.daysRemaining === 0 ? 'Today' : `${birthday.daysRemaining}d`}
                  </Text>
                </View>
              )) : (
                <SectionMessage
                  icon={state.errors.birthdays ? 'alert-circle-outline' : 'calendar-outline'}
                  tone={state.errors.birthdays ? 'error' : 'neutral'}
                  title={state.errors.birthdays ? 'Birthdays unavailable' : 'No upcoming birthdays'}
                  message={state.errors.birthdays || 'There are no upcoming birthdays in the current server list.'}
                  actionLabel={state.errors.birthdays ? 'Retry birthdays' : undefined}
                  onAction={state.errors.birthdays ? () => loadDashboard({ scope: 'birthdays' }) : undefined}
                />
              )}

              {hasOrganizationScope ? (
                <>
                  <View style={styles.subsectionDivider} />
                  <Text style={styles.subsectionTitle}>Holidays</Text>
                  {overview?.upcomingHolidays?.length ? overview.upcomingHolidays.map((holiday) => (
                    <View key={holiday.id} style={styles.eventRow}>
                      <View style={styles.eventDateIcon}>
                        <Ionicons name="calendar-outline" size={18} color={colors.primary} />
                      </View>
                      <Text style={[styles.eventTitle, styles.eventTitleFlexible]} numberOfLines={2}>
                        {holiday.holidayName}
                      </Text>
                      <Text style={styles.eventMeta}>{formatAuthoritativeDate(holiday.date)}</Text>
                    </View>
                  )) : overview?.upcomingHolidays ? (
                    <Text style={styles.emptyInline}>No upcoming holidays were returned.</Text>
                  ) : (
                    <Text style={styles.emptyInline}>Holiday information is unavailable.</Text>
                  )}
                </>
              ) : null}
            </View>

            {hasOrganizationScope ? (
              <View style={styles.sectionCard}>
                <SectionHeader title="Recent activity" subtitle="Latest organization updates" icon="time" />
                {overview?.recentActivities?.length ? overview.recentActivities.slice(0, 6).map((activity) => (
                  <View key={activity.id} style={styles.activityRow}>
                    <View style={styles.activityMarker} />
                    <View style={styles.activityCopy}>
                      <Text style={styles.activityText}>{activity.activity}</Text>
                      <Text style={styles.activityTime}>{activity.time}</Text>
                    </View>
                  </View>
                )) : overview?.recentActivities ? (
                  <Text style={styles.emptyInline}>No recent activity was returned.</Text>
                ) : (
                  <Text style={styles.emptyInline}>Recent activity is unavailable.</Text>
                )}
              </View>
            ) : null}
          </>
        ) : null}

        <View style={styles.sectionCard}>
          <SectionHeader
            title="Admin tools"
            subtitle="Search or browse your authorized modules"
            icon="grid"
          />
          {permissionsLoading ? (
            <View style={styles.inlineLoading}>
              <ActivityIndicator color={colors.primary} />
              <Text style={styles.inlineLoadingText}>Checking permissions...</Text>
            </View>
          ) : permissionsError ? (
            <SectionMessage
              tone="error"
              icon="lock-closed-outline"
              title="Unable to verify modules"
              message={permissionsError}
              actionLabel="Retry permissions"
              onAction={refreshPermissions}
            />
          ) : safeViewableModules.length ? (
            <View style={styles.moduleHub}>
              <AdminSearchField
                value={moduleQuery}
                onChangeText={setModuleQuery}
                placeholder="Search authorized modules"
              />
              {moduleSections.length ? moduleSections.map((section) => {
                const expanded = Boolean(moduleQuery.trim()) || expandedGroups.has(section.key);
                return (
                  <View key={section.key} style={styles.moduleGroup}>
                    <TouchableOpacity
                      style={styles.moduleGroupHeader}
                      onPress={() => toggleModuleGroup(section.key)}
                      accessibilityRole="button"
                      accessibilityState={{ expanded }}
                      accessibilityLabel={`${section.label}, ${section.data.length} modules`}
                    >
                      <View style={styles.moduleGroupIcon}>
                        <Ionicons name={section.icon} size={18} color={colors.primary} />
                      </View>
                      <Text style={styles.moduleGroupTitle}>{section.label}</Text>
                      <Text style={styles.moduleCount}>{section.data.length}</Text>
                      <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
                    </TouchableOpacity>
                    {expanded ? (
                      <View style={styles.moduleList}>
                        {section.data.map((module) => (
                          <ModuleRow
                            key={module.moduleId || module.moduleName}
                            module={module}
                            onPress={IMPLEMENTED_ADMIN_MODULE_ROUTES[module.moduleName]
                              ? () => navigation.navigate(IMPLEMENTED_ADMIN_MODULE_ROUTES[module.moduleName])
                              : undefined}
                          />
                        ))}
                      </View>
                    ) : null}
                  </View>
                );
              }) : (
                <Text style={styles.emptyInline}>No authorized modules match your search.</Text>
              )}
            </View>
          ) : (
            <SectionMessage
              icon="lock-closed-outline"
              title="No modules available"
              message="No mobile modules are currently granted for this account."
            />
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.dashboard.background },
  content: { padding: spacing.screen, paddingBottom: spacing.xxxl * 3, gap: spacing.dashboardSectionGap },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.lg },
  headerCopy: { flex: 1, minWidth: 0 },
  eyebrow: { color: colors.primary, fontSize: fontSizes.xs, fontWeight: fontWeights.extraBold, letterSpacing: 1 },
  greeting: { marginTop: spacing.sm, color: colors.textSecondary, fontSize: fontSizes.base },
  adminName: { marginTop: spacing.xs, color: colors.textHeading, fontSize: fontSizes.dashboardTitle, fontWeight: fontWeights.extraBold },
  organization: { marginTop: spacing.xs, color: colors.textSecondary, fontSize: fontSizes.body, lineHeight: 19 },
  logoutIcon: { width: sizes.minTouchTarget, height: sizes.minTouchTarget, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.dangerBackground, borderWidth: 1, borderColor: colors.navigation.logoutBorder },
  accountStrip: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, padding: spacing.xl, borderRadius: radii.md, borderWidth: 1, borderColor: colors.dashboard.cardBorder, backgroundColor: colors.surface, ...shadows.subtle },
  avatar: { width: 42, height: 42, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryTint },
  avatarText: { color: colors.primary, fontSize: fontSizes.headerTitle, fontWeight: fontWeights.extraBold },
  accountCopy: { flex: 1, minWidth: 0 },
  accountLabel: { color: colors.textHeading, fontSize: fontSizes.body, fontWeight: fontWeights.bold },
  accountEmail: { marginTop: spacing.xs, color: colors.textSecondary, fontSize: fontSizes.md },
  sectionCard: { padding: spacing.xxl, borderRadius: radii.dashboardCard, borderWidth: 1, borderColor: colors.dashboard.cardBorder, backgroundColor: colors.dashboard.cardSurface, ...shadows.dashboard },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xxl, gap: spacing.lg },
  sectionIcon: { width: sizes.dashboardMetricIcon, height: sizes.dashboardMetricIcon, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryTint },
  sectionHeadingCopy: { flex: 1, minWidth: 0 },
  sectionTitle: { color: colors.textHeading, fontSize: fontSizes.dashboardSectionTitle, fontWeight: fontWeights.extraBold },
  sectionSubtitle: { marginTop: spacing.xs, color: colors.textSecondary, fontSize: fontSizes.md },
  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.dashboardGap },
  metricCard: { width: '47.8%', minHeight: 116, padding: spacing.xl, borderRadius: radii.dashboardMetric, borderWidth: 1, borderColor: colors.dashboard.cardBorder, backgroundColor: colors.dashboard.metricSurface },
  metricIcon: { width: sizes.dashboardMetricIcon, height: sizes.dashboardMetricIcon, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' },
  metricValue: { marginTop: spacing.lg, color: colors.textHeading, fontSize: fontSizes.dashboardMetricValue, fontWeight: fontWeights.extraBold },
  metricLabel: { marginTop: spacing.xs, color: colors.textSecondary, fontSize: fontSizes.metricLabel, lineHeight: 15, fontWeight: fontWeights.semibold },
  attendanceGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.dashboardGap },
  attendanceItem: { width: '47.8%', minHeight: 78, padding: spacing.xl, borderRadius: radii.md },
  attendanceValue: { fontSize: fontSizes.title, fontWeight: fontWeights.extraBold },
  attendanceLabel: { marginTop: spacing.xs, color: colors.textSecondary, fontSize: fontSizes.md, fontWeight: fontWeights.semibold },
  messagePanel: { alignItems: 'center', padding: spacing.xxl, borderRadius: radii.md, backgroundColor: colors.dashboard.emptySurface, borderWidth: 1, borderColor: colors.borderSoft },
  errorPanel: { backgroundColor: colors.dangerBackground, borderColor: colors.dangerBorder },
  messageTitle: { marginTop: spacing.md, color: colors.textHeading, fontSize: fontSizes.body, fontWeight: fontWeights.extraBold, textAlign: 'center' },
  messageCopy: { marginTop: spacing.sm, color: colors.textSecondary, fontSize: fontSizes.md, lineHeight: 18, textAlign: 'center' },
  secondaryButton: { minHeight: sizes.minTouchTarget, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, marginTop: spacing.lg, paddingHorizontal: spacing.xxl, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  secondaryButtonText: { color: colors.primary, fontSize: fontSizes.base, fontWeight: fontWeights.bold },
  subsectionTitle: { marginBottom: spacing.md, color: colors.textSecondary, fontSize: fontSizes.sm, fontWeight: fontWeights.extraBold, textTransform: 'uppercase', letterSpacing: 1 },
  subsectionDivider: { height: 1, marginVertical: spacing.xxl, backgroundColor: colors.divider },
  eventRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.dashboard.birthdayDivider },
  eventDateIcon: { width: 36, height: 36, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryTintSoft },
  eventCopy: { flex: 1, minWidth: 0 },
  eventTitle: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: fontWeights.bold },
  eventTitleFlexible: { flex: 1, minWidth: 0 },
  eventMeta: { marginTop: spacing.xs, color: colors.textSecondary, fontSize: fontSizes.md },
  daysBadge: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radii.pill, overflow: 'hidden', color: colors.success, backgroundColor: colors.dashboard.birthdayBadge, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  emptyInline: { paddingVertical: spacing.lg, color: colors.textSecondary, fontSize: fontSizes.base, lineHeight: 19, textAlign: 'center' },
  activityRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.lg, paddingVertical: spacing.md },
  activityMarker: { width: 9, height: 9, marginTop: spacing.sm, borderRadius: radii.pill, backgroundColor: colors.primary },
  activityCopy: { flex: 1, minWidth: 0 },
  activityText: { color: colors.textPrimary, fontSize: fontSizes.base, lineHeight: 19 },
  activityTime: { marginTop: spacing.xs, color: colors.textMuted, fontSize: fontSizes.sm },
  inlineLoading: { minHeight: 80, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  inlineLoadingText: { color: colors.textSecondary, fontSize: fontSizes.base },
  moduleHub: { gap: spacing.md },
  moduleGroup: { borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, overflow: 'hidden' },
  moduleGroupHeader: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, backgroundColor: colors.primaryTintSoft },
  moduleGroupIcon: { width: 32, height: 32, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryTint },
  moduleGroupTitle: { flex: 1, minWidth: 0, color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: fontWeights.extraBold },
  moduleCount: { minWidth: 24, color: colors.primary, fontSize: fontSizes.sm, fontWeight: fontWeights.extraBold, textAlign: 'center' },
  moduleList: { gap: spacing.sm, padding: spacing.sm },
  moduleRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', padding: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.borderSoft, backgroundColor: colors.mutedBackground },
  moduleIcon: { width: 36, height: 36, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryTint },
  moduleCopy: { flex: 1, minWidth: 0, marginHorizontal: spacing.md },
  moduleName: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: fontWeights.bold },
  moduleSubtitle: { marginTop: spacing.xs, color: colors.textSecondary, fontSize: fontSizes.sm },
  comingSoonBadge: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radii.pill, backgroundColor: colors.primaryTintSoft },
  comingSoonText: { color: colors.primary, fontSize: fontSizes.xs, fontWeight: fontWeights.extraBold },
  skeletonHero: { height: 72, borderRadius: radii.md, backgroundColor: colors.dashboard.skeleton },
  skeletonGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.dashboardGap, marginTop: spacing.dashboardSectionGap },
  skeletonMetric: { width: '47.8%', height: 116, borderRadius: radii.dashboardMetric, backgroundColor: colors.dashboard.skeleton },
  skeletonSection: { height: 170, marginTop: spacing.dashboardSectionGap, borderRadius: radii.dashboardCard, backgroundColor: colors.dashboard.skeleton },
});
