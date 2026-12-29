import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  Easing,
  FlatList,
  Linking,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import * as Crypto from 'expo-crypto';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';

import AppTextInput from '../../shared/components/AppTextInput';
import {
  getCurrentLocation,
  getLocationPermissionStatus,
  requestLocationPermission,
} from '../../services/locationService';
import {
  colors,
  fontSizes,
  fontWeights,
  radii,
  shadows,
  sizes,
  spacing,
} from '../../theme';
import {
  checkInAttendance,
  checkOutAttendance,
  getAttendanceHistory,
  getAttendanceSettings,
} from './attendanceApi';
import AttendanceSelfieCamera from './AttendanceSelfieCamera';
import {
  getOrCreateAttemptLocationPromise,
  isUsableAttendanceLocation,
} from './attendanceAttemptPipeline';
import {
  attachAttendanceLocationTiming,
  recordAttendanceLocationStage,
} from './attendanceLocationTelemetry';
import { executeBiometricStage } from './attendanceBiometricFlow';
import {
  authorizeAttendanceSecurity,
  getAttendanceSecurityMutationFields,
  isMatchingSecurityAttempt,
  isSecurityAuthorizationUsable,
} from './attendanceSecurityFlow';
import { removeAttendanceSelfie } from './attendanceSelfieUtils';
import {
  FACE_CONSENT_VERSION,
  getFaceStatus,
  registerFace,
  verifyFace,
} from './faceRecognitionApi';

function devBiometricStage(event, details) {
  if (!__DEV__) return;
  console.log('[Attendance Biometric Stage]', { event, ...details });
}

const DEFAULT_CHECK_IN_START_TIME = '08:55:00';
const ATTENDANCE_LOCATION_MAX_AGE_MS = 30000;
const ATTENDANCE_ADDRESS_WAIT_MS = 500;
const TERMINAL_LOCATION_FAILURE_CODES = new Set([
  'MOCK_LOCATION_DETECTED',
  'LOCATION_SERVICES_DISABLED',
  'LOCATION_PRECISE_PERMISSION_REQUIRED',
]);
const REASON_SUBMISSION_STATE = {
  IDLE: 'idle',
  SUBMITTING: 'submitting',
  VERIFYING: 'verifying',
  UNCONFIRMED: 'unconfirmed',
  COMPLETED: 'completed',
};
const BIOMETRIC_PHASE = {
  IDLE: 'idle',
  CONSENT: 'consent',
  PERMISSION: 'permission',
  DETECTING: 'detecting',
  REGISTERING: 'registering',
  VERIFYING: 'verifying',
  LOCATION: 'waiting-for-location',
  SUBMITTING: 'submitting-attendance',
  SUCCESS: 'success',
  ERROR: 'error',
};

function normalizeFaceProfileStatus(payload) {
  const source = payload?.data ?? payload?.result ?? payload ?? {};
  const isRegistered = Boolean(source.isRegistered ?? source.IsRegistered);
  const isRevoked = Boolean(source.isRevoked ?? source.IsRevoked);
  const requiresReRegistration = Boolean(
    source.requiresReRegistration ?? source.RequiresReRegistration
  );
  const registrationFlag = source.requiresRegistration ?? source.RequiresRegistration;
  const requiresRegistration = registrationFlag === undefined
    ? !isRegistered
    : Boolean(registrationFlag);
  const allowAlternativeAttendance = Boolean(
    source.allowAlternativeAttendance ?? source.AllowAlternativeAttendance
  );

  return {
    ...source,
    isRegistered,
    isRevoked,
    requiresReRegistration,
    requiresRegistration,
    allowAlternativeAttendance,
    isActive: isRegistered && !isRevoked && !requiresRegistration && !requiresReRegistration,
  };
}

function parseTimeToSeconds(value) {
  const normalized = String(value || '').trim();
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(normalized);

  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3] || 0);

  if (
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59 ||
    seconds < 0 ||
    seconds > 59
  ) {
    return null;
  }

  return hours * 3600 + minutes * 60 + seconds;
}

function getCurrentLocalSeconds(date = new Date()) {
  return date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds();
}

function isBeforeConfiguredTime(date, configuredTime) {
  const configuredSeconds = parseTimeToSeconds(configuredTime);
  if (configuredSeconds === null) return false;

  return getCurrentLocalSeconds(date) < configuredSeconds;
}

function formatBackendTime12h(value) {
  const seconds = parseTimeToSeconds(value);
  if (seconds === null) return '';

  const hours24 = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 || 12;

  return `${hours12}:${String(minutes).padStart(2, '0')} ${period}`;
}

function formatTime12h(timeStr) {
  if (!timeStr || timeStr === '--' || timeStr === '-') return '--';
  try {
    if (timeStr.toLowerCase().includes('am') || timeStr.toLowerCase().includes('pm')) {
      return timeStr;
    }
    const dateObj = new Date(timeStr);
    if (isNaN(dateObj.getTime())) {
      const parts = timeStr.split(':');
      if (parts.length >= 2) {
        let hours = parseInt(parts[0], 10);
        const minutes = parts[1];
        const ampm = hours >= 12 ? 'PM' : 'AM';
        hours = hours % 12;
        hours = hours || 12;
        const formattedHours = hours < 10 ? `0${hours}` : hours;
        return `${formattedHours}:${minutes} ${ampm}`;
      }
      return timeStr;
    }
    return dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    return timeStr;
  }
}

function getStatusBadgeStyle(status) {
  const s = (status || '').toLowerCase();
  if (s === 'lmc' || s.includes('late & missed checkout') || s.includes('late missed checkout')) {
    return { bg: colors.warningBackground, color: colors.warning };
  } else if (s === 'mc' || s.includes('missed checkout')) {
    return { bg: colors.warningBackground, color: colors.warning };
  }
  if (s.includes('present')) {
    return { bg: colors.successBackground, color: colors.success };
  } else if (s.includes('absent')) {
    return { bg: colors.dangerBorder, color: colors.error };
  } else if (s.includes('late')) {
    return { bg: colors.warningBackground, color: colors.warning };
  } else if (s.includes('half') || s.includes('leave') || s.includes('loss')) {
    return { bg: colors.indigoBackground, color: colors.indigo };
  } else if (s.includes('weekend') || s.includes('holiday')) {
    return { bg: colors.divider, color: colors.textSecondary };
  }
  return { bg: colors.mutedBackground, color: colors.placeholder };
}

function formatAttendanceStatusLabel(status) {
  const normalized = String(status || '').trim();
  const lower = normalized.toLowerCase();
  if (lower === 'mc' || lower === 'missed checkout') {
    return 'Missed Checkout';
  }
  if (
    lower === 'lmc' ||
    lower === 'late & missed checkout' ||
    lower === 'late missed checkout'
  ) {
    return 'Late & Missed Checkout';
  }
  return normalized || '--';
}

function getHistoryRecordDisplayValues(record = {}) {
  const statusVal = record.status || record.attendanceStatus || '-';

  return {
    dayName: record.day || record.dayName || 'Day',
    dateVal: record.date || record.attendanceDate || '--',
    inVal: formatTime12h(record.checkIn || record.checkInTime),
    outVal: formatTime12h(record.checkOut || record.checkOutTime),
    hoursVal: record.hours || record.totalHours || '--',
    statusVal,
    statusLabel: formatAttendanceStatusLabel(statusVal),
  };
}

function AttendanceDetailRow({ icon, label, value }) {
  return (
    <View style={styles.attendanceDetailRow}>
      <View style={styles.attendanceDetailIcon}>
        <Ionicons name={icon} size={18} color={colors.primary} />
      </View>
      <View style={styles.attendanceDetailCopy}>
        <Text style={styles.attendanceDetailLabel}>{label}</Text>
        <Text style={styles.attendanceDetailValue}>{value || '--'}</Text>
      </View>
    </View>
  );
}

function getCurrentStatusMeta(isCheckedIn, isCheckedOut) {
  if (isCheckedOut) {
    return {
      label: 'Checked out',
      bg: colors.attendance.checkedOutBackground,
      color: colors.attendance.checkedOutText,
      icon: 'checkmark-done-outline',
    };
  }
  if (isCheckedIn) {
    return {
      label: 'Live attendance',
      bg: colors.attendance.checkedInBackground,
      color: colors.success,
      icon: null,
    };
  }
  return {
    label: 'Pending check-in',
    bg: colors.attendance.statusPendingBackground,
    color: colors.attendance.statusPendingText,
    icon: 'time-outline',
  };
}

function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function getAttendanceDateKey(value) {
  const text = String(value || '').trim();
  if (!text) return '';

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  const numericMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  if (numericMatch) {
    return [
      numericMatch[3],
      String(numericMatch[2]).padStart(2, '0'),
      String(numericMatch[1]).padStart(2, '0'),
    ].join('-');
  }

  const namedMonthMatch = /^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})$/.exec(text);
  if (namedMonthMatch) {
    const months = {
      jan: 1,
      feb: 2,
      mar: 3,
      apr: 4,
      may: 5,
      jun: 6,
      jul: 7,
      aug: 8,
      sep: 9,
      oct: 10,
      nov: 11,
      dec: 12,
    };
    const month = months[namedMonthMatch[2].slice(0, 3).toLowerCase()];

    if (month) {
      return [
        namedMonthMatch[3],
        String(month).padStart(2, '0'),
        String(namedMonthMatch[1]).padStart(2, '0'),
      ].join('-');
    }
  }

  return '';
}

function hasValidAttendanceTime(value) {
  const normalized = String(value ?? '').trim();
  return normalized !== '' && normalized !== '--' && normalized !== '-';
}

function findTodayRecordFromCurrentWeek(records, now = new Date()) {
  if (!Array.isArray(records)) return null;

  const explicitlyToday = records.find((record) => record?.isToday === true);
  if (explicitlyToday) return explicitlyToday;

  const todayDateKey = getLocalDateKey(now);
  const exactDateRecord = records.find((record) => {
    const recordDate =
      record?.date ??
      record?.attendanceDate ??
      record?.attendanceDay ??
      '';

    return getAttendanceDateKey(recordDate) === todayDateKey;
  });

  if (exactDateRecord) return exactDateRecord;

  /*
   * Weekday fallback is safe only for the CURRENT WEEK response.
   * Never use this path for Last Week, Month, or Last Month data.
   */
  const currentDayLong = now
    .toLocaleDateString('en-US', { weekday: 'long' })
    .toLowerCase();
  const currentDayShort = now
    .toLocaleDateString('en-US', { weekday: 'short' })
    .toLowerCase();

  return (
    records.find((record) => {
      const day = String(record?.day ?? record?.dayName ?? '')
        .trim()
        .toLowerCase();

      return day === currentDayLong || day === currentDayShort;
    }) || null
  );
}

function formatLocalTimeForState(date = new Date()) {
  return [
    String(date.getHours()).padStart(2, '0'),
    String(date.getMinutes()).padStart(2, '0'),
    String(date.getSeconds()).padStart(2, '0'),
  ].join(':');
}

function createAttendanceTiming(type, selfie, { startedAt = Date.now(), attemptId = null } = {}) {
  const allowedDetailKeys = new Set([
    'durationMs',
    'requestDurationMs',
    'permissionResult',
    'source',
    'accuracyAccepted',
    'status',
  ]);

  return {
    startedAt,
    mark(stage, details = {}) {
      if (!__DEV__) return;
      const { at = Date.now() } = details;
      const safeDetails = Object.fromEntries(
        Object.entries(details).filter(([key]) => allowedDetailKeys.has(key))
      );
      console.info('[Attendance Submission Timing]', {
        type,
        stage,
        elapsedMs: Math.max(0, at - startedAt),
        selfieBytes: Number(selfie?.size || 0),
        attemptId,
        ...safeDetails,
      });
    },
  };
}

function createRequestLifecycleTiming(timing, prefix = 'post') {
  let requestStartedAt = null;

  return ({ stage, status }) => {
    if (stage === 'HTTP_REQUEST_STARTED') {
      requestStartedAt = Date.now();
      timing?.mark(`${prefix}-start`);
    }

    if (stage === 'HTTP_RESPONSE_RECEIVED') {
      timing?.mark(`${prefix}-end`, {
        status,
        requestDurationMs: requestStartedAt ? Date.now() - requestStartedAt : null,
      });
    }
  };
}

export default function MyAttendanceScreen() {
  const { width } = useWindowDimensions();
  const isSmallDevice = width < 360;
  const isTablet = width >= 768;
  const horizontalPadding = isSmallDevice ? spacing.lg : isTablet ? 28 : spacing.screen;

  const [activeTab, setActiveTab] = useState('Week');
  const [historyList, setHistoryList] = useState([]);
  const [historyError, setHistoryError] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [selectedHistoryRecord, setSelectedHistoryRecord] = useState(null);
  const [isCheckedIn, setIsCheckedIn] = useState(false);
  const [isCheckedOut, setIsCheckedOut] = useState(false);
  const [checkInTime, setCheckInTime] = useState('--');
  const [checkOutTime, setCheckOutTime] = useState('--');
  const [totalHours, setTotalHours] = useState('--');
  const [isLoadingToday, setIsLoadingToday] = useState(true);
  const [todayError, setTodayError] = useState('');
  const [attendanceSettings, setAttendanceSettings] = useState(null);
  const [isLoadingAttendanceSettings, setIsLoadingAttendanceSettings] = useState(true);
  const [attendanceSettingsError, setAttendanceSettingsError] = useState('');
  const [currentTime, setCurrentTime] = useState(() => new Date());

  const [isCheckingIn, setIsCheckingIn] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [attendanceSubmissionStage, setAttendanceSubmissionStage] = useState('');

  const [isReasonModalVisible, setIsReasonModalVisible] = useState(false);
  const [locationReason, setLocationReason] = useState('');
  const [lastCapturedLocation, setLastCapturedLocation] = useState(null);
  const [isSubmittingReason, setIsSubmittingReason] = useState(false);
  const [isVerifyingReasonSubmission, setIsVerifyingReasonSubmission] = useState(false);
  const [reasonSubmissionState, setReasonSubmissionState] = useState(REASON_SUBMISSION_STATE.IDLE);
  const [reasonSubmissionError, setReasonSubmissionError] = useState('');
  const [selfieFlowType, setSelfieFlowType] = useState('');
  const [lastCheckoutSelfie, setLastCheckoutSelfie] = useState(null);
  const [unconfirmedAttendance, setUnconfirmedAttendance] = useState(null);
  const [isVerifyingAttendance, setIsVerifyingAttendance] = useState(false);
  const [faceProfileStatus, setFaceProfileStatus] = useState(null);
  const [faceStatusError, setFaceStatusError] = useState('');
  const [isLoadingFaceStatus, setIsLoadingFaceStatus] = useState(true);
  const [isRegistrationConsentVisible, setIsRegistrationConsentVisible] = useState(false);
  const [hasBiometricConsent, setHasBiometricConsent] = useState(false);
  const [cameraMode, setCameraMode] = useState('verification');
  const [lastCheckoutVerificationId, setLastCheckoutVerificationId] = useState('');
  const [biometricPhase, setBiometricPhase] = useState(BIOMETRIC_PHASE.IDLE);
  const [locationPermissionRequest, setLocationPermissionRequest] = useState(null);
  const [isRequestingLocationPermission, setIsRequestingLocationPermission] = useState(false);
  const [biometricSuccess, setBiometricSuccess] = useState(null);

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(30)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const historyRequestIdRef = useRef(0);
  const todayRequestIdRef = useRef(0);
  const activeTabRef = useRef(activeTab);
  const reasonSubmissionLockRef = useRef(false);
  const attendanceMutationGuardRef = useRef(null);
  const attendanceFlowLockRef = useRef(false);
  const lastCheckoutSelfieRef = useRef(null);
  const unconfirmedAttendanceRef = useRef(null);
  const attendanceAttemptRef = useRef(null);
  const attendanceAttemptSequenceRef = useRef(0);
  const checkoutTimingRef = useRef(null);
  const lastCheckoutVerificationIdRef = useRef('');

  const effectiveCheckInStartTime =
    attendanceSettings?.checkInStartTime || DEFAULT_CHECK_IN_START_TIME;
  const checkInOpeningLabel =
    formatBackendTime12h(effectiveCheckInStartTime) || '8:55 AM';
  const isBeforeCheckInStartTime = isBeforeConfiguredTime(
    currentTime,
    effectiveCheckInStartTime
  );
  const isCheckInDisabled =
    isCheckedIn ||
    isCheckedOut ||
    isLoadingToday ||
    isCheckingIn ||
    isCheckingOut ||
    isLoadingAttendanceSettings ||
    isBeforeCheckInStartTime ||
    Boolean(selfieFlowType) ||
    Boolean(locationPermissionRequest) ||
    isLoadingFaceStatus ||
    Boolean(unconfirmedAttendance);
  const isCheckOutDisabled =
    isLoadingToday ||
    isCheckingIn ||
    isCheckingOut ||
    !isCheckedIn ||
    isCheckedOut ||
    Boolean(selfieFlowType) ||
    Boolean(locationPermissionRequest) ||
    isLoadingFaceStatus ||
    Boolean(unconfirmedAttendance);
  const attendanceSubtitle = isCheckedOut
    ? 'Your checkout has been recorded for today.'
    : isCheckedIn
      ? 'Checkout remains available after your workday.'
      : isLoadingAttendanceSettings
        ? 'Loading attendance timing...'
        : isBeforeCheckInStartTime
          ? `Check-in opens at ${checkInOpeningLabel}.`
          : 'Check-in is available now.';
  const isReasonSubmissionBusy =
    reasonSubmissionState === REASON_SUBMISSION_STATE.SUBMITTING ||
    reasonSubmissionState === REASON_SUBMISSION_STATE.VERIFYING ||
    isSubmittingReason ||
    isVerifyingReasonSubmission;
  const isReasonSubmissionUnconfirmed =
    reasonSubmissionState === REASON_SUBMISSION_STATE.UNCONFIRMED;

  const clearExpiredAttendanceMutationGuard = useCallback((now = new Date()) => {
    const guard = attendanceMutationGuardRef.current;
    if (guard && guard.dateKey !== getLocalDateKey(now)) {
      attendanceMutationGuardRef.current = null;
      return null;
    }
    return guard;
  }, []);

  const setAttendanceMutationGuard = useCallback((guard) => {
    attendanceMutationGuardRef.current = {
      dateKey: getLocalDateKey(new Date()),
      createdAt: Date.now(),
      ...guard,
    };
  }, []);

  const applyTodayRecord = useCallback((record) => {
    const guard = clearExpiredAttendanceMutationGuard(new Date());
    const rawCheckIn =
      record?.checkIn ??
      record?.checkInTime ??
      record?.checkinTime ??
      record?.inTime ??
      '';

    const rawCheckOut =
      record?.checkOut ??
      record?.checkOutTime ??
      record?.checkoutTime ??
      record?.outTime ??
      '';

    const rawHours =
      record?.hours ??
      record?.totalHours ??
      record?.workingHours ??
      record?.workedHours ??
      record?.duration ??
      '--';

    const checkedIn = hasValidAttendanceTime(rawCheckIn);
    const checkedOut = hasValidAttendanceTime(rawCheckOut);
    let nextCheckedIn = checkedIn;
    let nextCheckedOut = checkedOut;
    let nextCheckInTime = checkedIn ? formatTime12h(rawCheckIn) : '--';
    let nextCheckOutTime = checkedOut ? formatTime12h(rawCheckOut) : '--';

    if (guard?.type === 'checkin') {
      if (!nextCheckedIn && hasValidAttendanceTime(guard.checkInTime)) {
        nextCheckedIn = true;
        nextCheckInTime = formatTime12h(guard.checkInTime);
      } else if (nextCheckedIn) {
        attendanceMutationGuardRef.current = null;
      }
    }

    if (guard?.type === 'checkout') {
      if (!nextCheckedOut && hasValidAttendanceTime(guard.checkOutTime)) {
        nextCheckedIn = true;
        nextCheckedOut = true;
        nextCheckOutTime = formatTime12h(guard.checkOutTime);
      } else if (nextCheckedOut) {
        attendanceMutationGuardRef.current = null;
      }
    }

    setIsCheckedIn(nextCheckedIn);
    setIsCheckedOut(nextCheckedOut);
    setCheckInTime(nextCheckInTime);
    setCheckOutTime(nextCheckOutTime);
    setTotalHours(
      rawHours !== null &&
        rawHours !== undefined &&
        String(rawHours).trim() !== ''
        ? String(rawHours)
        : '--'
    );
  }, [clearExpiredAttendanceMutationGuard]);

  const resetTodayStatus = useCallback(() => {
    setIsCheckedIn(false);
    setIsCheckedOut(false);
    setCheckInTime('--');
    setCheckOutTime('--');
    setTotalHours('--');
  }, []);

  const loadTodayStatus = useCallback(async ({ silent = false } = {}) => {
    const requestId = todayRequestIdRef.current + 1;
    todayRequestIdRef.current = requestId;
    if (!silent) setIsLoadingToday(true);

    try {
      const res = await getAttendanceHistory('Week');

      if (requestId !== todayRequestIdRef.current) return;

      if (!res.success || !Array.isArray(res.data)) {
        setTodayError(res.message || 'Unable to load today attendance.');
        return;
      }

      const todayRecord = findTodayRecordFromCurrentWeek(res.data, new Date());

      if (!todayRecord) {
        if (clearExpiredAttendanceMutationGuard(new Date())) {
          setTodayError('');
          return;
        }
        resetTodayStatus();
        setTodayError('');
        return;
      }

      applyTodayRecord(todayRecord);
      setTodayError('');
    } catch (error) {
      setTodayError(error?.message || 'Unable to load today attendance.');
    } finally {
      if (requestId === todayRequestIdRef.current) {
        setIsLoadingToday(false);
      }
    }
  }, [applyTodayRecord, clearExpiredAttendanceMutationGuard, resetTodayStatus]);

  const loadAttendanceSettings = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setIsLoadingAttendanceSettings(true);

    try {
      const result = await getAttendanceSettings();

      if (result.success && result.data?.checkInStartTime) {
        setAttendanceSettings(result.data);
        setAttendanceSettingsError('');
      } else {
        setAttendanceSettingsError(result.message || 'Unable to load attendance timing.');
      }
    } finally {
      setIsLoadingAttendanceSettings(false);
    }
  }, []);

  const loadFaceProfileStatus = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setIsLoadingFaceStatus(true);
    const result = await getFaceStatus();
    if (result.success) {
      setFaceProfileStatus(normalizeFaceProfileStatus(result.data));
      setFaceStatusError('');
    } else {
      setFaceStatusError(result.message || 'Unable to load face registration status.');
    }
    setIsLoadingFaceStatus(false);
    return result;
  }, []);

  const loadHistoryData = useCallback(async (period, { silent = false } = {}) => {
    const requestId = historyRequestIdRef.current + 1;
    historyRequestIdRef.current = requestId;
    if (!silent) setIsLoadingHistory(true);
    setHistoryError('');

    try {
      const res = await getAttendanceHistory(period);

      if (requestId !== historyRequestIdRef.current) return;

      if (res.success && Array.isArray(res.data)) {
        setHistoryList(res.data);
        setHistoryError('');
      } else {
        if (!silent) {
          setHistoryList([]);
        }
        setHistoryError(res.message || 'Unable to load attendance history.');
      }
    } catch (error) {
      if (requestId === historyRequestIdRef.current) {
        if (!silent) {
          setHistoryList([]);
        }
        setHistoryError(error?.message || 'Unable to load attendance history.');
      }
    } finally {
      if (requestId === historyRequestIdRef.current) {
        setIsLoadingHistory(false);
      }
    }
  }, []);

  const refreshAttendanceAfterMutation = useCallback(async () => {
    const period = activeTabRef.current;

    if (period !== 'Week') {
      await Promise.all([
        loadTodayStatus({ silent: true }),
        loadHistoryData(period, { silent: true }),
      ]);
      return;
    }

    const historyRequestId = historyRequestIdRef.current + 1;
    const todayRequestId = todayRequestIdRef.current + 1;
    historyRequestIdRef.current = historyRequestId;
    todayRequestIdRef.current = todayRequestId;

    try {
      const result = await getAttendanceHistory('Week');

      if (!result.success || !Array.isArray(result.data)) {
        const message = result.message || 'Unable to refresh attendance.';
        if (historyRequestId === historyRequestIdRef.current) setHistoryError(message);
        if (todayRequestId === todayRequestIdRef.current) setTodayError(message);
        return;
      }

      if (historyRequestId === historyRequestIdRef.current) {
        setHistoryList(result.data);
        setHistoryError('');
      }

      if (todayRequestId === todayRequestIdRef.current) {
        const todayRecord = findTodayRecordFromCurrentWeek(result.data, new Date());
        if (todayRecord) {
          applyTodayRecord(todayRecord);
        } else if (!clearExpiredAttendanceMutationGuard(new Date())) {
          resetTodayStatus();
        }
        setTodayError('');
      }
    } catch (error) {
      const message = error?.message || 'Unable to refresh attendance.';
      if (historyRequestId === historyRequestIdRef.current) setHistoryError(message);
      if (todayRequestId === todayRequestIdRef.current) setTodayError(message);
    } finally {
      if (historyRequestId === historyRequestIdRef.current) setIsLoadingHistory(false);
      if (todayRequestId === todayRequestIdRef.current) setIsLoadingToday(false);
    }
  }, [
    applyTodayRecord,
    clearExpiredAttendanceMutationGuard,
    loadHistoryData,
    loadTodayStatus,
    resetTodayStatus,
  ]);

  const releaseReasonSubmissionLock = useCallback(() => {
    reasonSubmissionLockRef.current = false;
    setIsSubmittingReason(false);
    setIsVerifyingReasonSubmission(false);
    setReasonSubmissionState(REASON_SUBMISSION_STATE.IDLE);
  }, []);

  const closeReasonModal = useCallback(async () => {
    if (reasonSubmissionLockRef.current) return;

    setIsReasonModalVisible(false);
    setLocationReason('');
    setLastCapturedLocation(null);
    const pendingSelfie = lastCheckoutSelfieRef.current;
    lastCheckoutSelfieRef.current = null;
    setLastCheckoutSelfie(null);
    lastCheckoutVerificationIdRef.current = '';
    setLastCheckoutVerificationId('');
    await removeAttendanceSelfie(pendingSelfie);
    checkoutTimingRef.current?.mark('reason-cancelled');
    checkoutTimingRef.current = null;
    if (attendanceAttemptRef.current) {
      attendanceAttemptRef.current.cancelled = true;
      attendanceAttemptRef.current = null;
    }
    attendanceFlowLockRef.current = false;
    setReasonSubmissionError('');
    setReasonSubmissionState(REASON_SUBMISSION_STATE.IDLE);
  }, []);

  const verifyCheckoutRecorded = useCallback(async ({ attempts = 3, delayMs = 1500 } = {}) => {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      if (attempt > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }

      const result = await getAttendanceHistory('Week');

      if (result.success && Array.isArray(result.data)) {
        const todayRecord = findTodayRecordFromCurrentWeek(result.data, new Date());
        const checkoutValue =
          todayRecord?.checkOut ??
          todayRecord?.checkOutTime ??
          todayRecord?.checkoutTime ??
          '';

        if (hasValidAttendanceTime(checkoutValue)) {
          return {
            confirmed: true,
            record: todayRecord,
          };
        }
      }
    }

    return {
      confirmed: false,
      record: null,
    };
  }, []);

  const verifyCheckInRecorded = useCallback(async ({ attempts = 3, delayMs = 1500 } = {}) => {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      if (attempt > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }

      const result = await getAttendanceHistory('Week');
      if (result.success && Array.isArray(result.data)) {
        const todayRecord = findTodayRecordFromCurrentWeek(result.data, new Date());
        const checkInValue =
          todayRecord?.checkIn ??
          todayRecord?.checkInTime ??
          todayRecord?.checkinTime ??
          '';

        if (hasValidAttendanceTime(checkInValue)) {
          return { confirmed: true, record: todayRecord };
        }
      }
    }

    return { confirmed: false, record: null };
  }, []);

  const completeCheckInSuccess = useCallback((source, selfie, message, onRefreshComplete) => {
    const rawCheckIn =
      source?.checkIn ??
      source?.checkInTime ??
      source?.checkinTime ??
      source?.data?.checkIn ??
      source?.data?.checkInTime ??
      '';
    const successfulCheckInTime = hasValidAttendanceTime(rawCheckIn)
      ? rawCheckIn
      : formatLocalTimeForState(new Date());
    const serverTime = formatTime12h(successfulCheckInTime);

    setIsCheckedIn(true);
    setIsCheckedOut(false);
    setCheckInTime(serverTime);
    setCheckOutTime('--');
    setAttendanceMutationGuard({ type: 'checkin', checkInTime: successfulCheckInTime });
    if (totalHours === '--' || !totalHours) setTotalHours('0h 0m');

    removeAttendanceSelfie(selfie);
    unconfirmedAttendanceRef.current = null;
    setUnconfirmedAttendance(null);
    if (attendanceAttemptRef.current?.type === 'checkin') {
      attendanceAttemptRef.current.cancelled = true;
      attendanceAttemptRef.current = null;
    }
    attendanceFlowLockRef.current = false;

    setBiometricPhase(BIOMETRIC_PHASE.SUCCESS);
    setBiometricSuccess({
      type: 'checkin',
      title: 'Checked in successfully',
      description: 'Your attendance has been recorded.',
      time: hasValidAttendanceTime(rawCheckIn) ? formatTime12h(rawCheckIn) : '',
      action: 'Done',
    });
    refreshAttendanceAfterMutation().then(
      () => onRefreshComplete?.(),
      () => onRefreshComplete?.()
    );
  }, [refreshAttendanceAfterMutation, setAttendanceMutationGuard, totalHours]);

  const completeReasonCheckoutSuccess = useCallback(
    (source, message, onRefreshComplete) => {
      const rawCheckOut =
        source?.checkOut ??
        source?.checkOutTime ??
        source?.checkoutTime ??
        source?.data?.checkOut ??
        source?.data?.checkOutTime ??
        '';
      const successfulCheckOutTime = hasValidAttendanceTime(rawCheckOut)
        ? rawCheckOut
        : formatLocalTimeForState(new Date());

      const rawHours =
        source?.hours ??
        source?.workingHours ??
        source?.totalHours ??
        source?.data?.hours ??
        source?.data?.workingHours ??
        source?.data?.totalHours ??
        '';

      setIsCheckedIn(true);
      setIsCheckedOut(true);
      setAttendanceMutationGuard({
        type: 'checkout',
        checkOutTime: successfulCheckOutTime,
      });

      setCheckOutTime(formatTime12h(successfulCheckOutTime));

      if (rawHours !== null && rawHours !== undefined && String(rawHours).trim()) {
        setTotalHours(String(rawHours));
      }

      setIsReasonModalVisible(false);
      setLocationReason('');
      setLastCapturedLocation(null);
      const completedSelfie = lastCheckoutSelfieRef.current;
      lastCheckoutSelfieRef.current = null;
      setLastCheckoutSelfie(null);
      lastCheckoutVerificationIdRef.current = '';
      setLastCheckoutVerificationId('');
      removeAttendanceSelfie(completedSelfie);
      unconfirmedAttendanceRef.current = null;
      setUnconfirmedAttendance(null);
      if (attendanceAttemptRef.current?.type === 'checkout') {
        attendanceAttemptRef.current.cancelled = true;
        attendanceAttemptRef.current = null;
      }
      checkoutTimingRef.current = null;
      attendanceFlowLockRef.current = false;
      setReasonSubmissionError('');
      setReasonSubmissionState(REASON_SUBMISSION_STATE.COMPLETED);
      releaseReasonSubmissionLock();

      setBiometricPhase(BIOMETRIC_PHASE.SUCCESS);
      setBiometricSuccess({
        type: 'checkout',
        title: 'Checked out successfully',
        description: 'Your attendance has been recorded.',
        time: hasValidAttendanceTime(rawCheckOut) ? formatTime12h(rawCheckOut) : '',
        action: 'Done',
      });

      refreshAttendanceAfterMutation().then(
        () => onRefreshComplete?.(),
        () => onRefreshComplete?.()
      );
    },
    [refreshAttendanceAfterMutation, releaseReasonSubmissionLock, setAttendanceMutationGuard]
  );

  const reconcileAlreadyCheckedOut = useCallback(async () => {
    setReasonSubmissionState(REASON_SUBMISSION_STATE.VERIFYING);
    setIsVerifyingReasonSubmission(true);
    const verification = await verifyCheckoutRecorded();
    setIsVerifyingReasonSubmission(false);

    if (verification.confirmed) {
      await completeReasonCheckoutSuccess(
        verification.record,
        'Your checkout has already been recorded.'
      );
      return true;
    }

    setReasonSubmissionState(REASON_SUBMISSION_STATE.IDLE);
    return false;
  }, [completeReasonCheckoutSuccess, verifyCheckoutRecorded]);

  const handleVerifyUnconfirmedCheckout = useCallback(async () => {
    if (reasonSubmissionState !== REASON_SUBMISSION_STATE.UNCONFIRMED) {
      return;
    }

    setReasonSubmissionState(REASON_SUBMISSION_STATE.VERIFYING);
    setIsVerifyingReasonSubmission(true);
    setReasonSubmissionError('');

    try {
      const verification = await verifyCheckoutRecorded({
        attempts: 3,
        delayMs: 1500,
      });

      if (verification.confirmed) {
        await completeReasonCheckoutSuccess(
          verification.record,
          'Your checkout has already been recorded.'
        );
        return;
      }

      setReasonSubmissionError(
        'Checkout status could not be confirmed. Refresh attendance before attempting checkout again.'
      );
      setReasonSubmissionState(REASON_SUBMISSION_STATE.UNCONFIRMED);
    } finally {
      setIsVerifyingReasonSubmission(false);
    }
  }, [completeReasonCheckoutSuccess, reasonSubmissionState, verifyCheckoutRecorded]);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  useEffect(() => {
    lastCheckoutSelfieRef.current = lastCheckoutSelfie;
  }, [lastCheckoutSelfie]);

  useEffect(() => {
    lastCheckoutVerificationIdRef.current = lastCheckoutVerificationId;
  }, [lastCheckoutVerificationId]);

  useEffect(() => {
    unconfirmedAttendanceRef.current = unconfirmedAttendance;
  }, [unconfirmedAttendance]);

  useEffect(() => () => {
    if (attendanceAttemptRef.current) {
      attendanceAttemptRef.current.cancelled = true;
    }
    removeAttendanceSelfie(lastCheckoutSelfieRef.current);
    removeAttendanceSelfie(unconfirmedAttendanceRef.current?.selfie);
  }, []);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 500, useNativeDriver: true }),
      Animated.timing(slideAnim, { toValue: 0, duration: 500, easing: Easing.out(Easing.back(1)), useNativeDriver: true }),
    ]).start();

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.25, duration: 1000, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 1000, useNativeDriver: true }),
      ])
    );
    pulseLoop.start();

    return () => pulseLoop.stop();
  }, [fadeAnim, pulseAnim, slideAnim]);

  useFocusEffect(
    useCallback(() => {
      setCurrentTime(new Date());
      loadTodayStatus();
      loadHistoryData(activeTabRef.current);
      loadAttendanceSettings();
      loadFaceProfileStatus();
    }, [loadAttendanceSettings, loadFaceProfileStatus, loadHistoryData, loadTodayStatus])
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
      clearExpiredAttendanceMutationGuard(new Date());
    }, 15000);

    return () => clearInterval(timer);
  }, [clearExpiredAttendanceMutationGuard]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        setCurrentTime(new Date());
        clearExpiredAttendanceMutationGuard(new Date());
        loadTodayStatus({ silent: true });
        loadAttendanceSettings({ silent: true });
        loadHistoryData(activeTabRef.current, { silent: true });
        loadFaceProfileStatus({ silent: true });
      }
    });

    return () => subscription.remove();
  }, [clearExpiredAttendanceMutationGuard, loadAttendanceSettings, loadFaceProfileStatus, loadHistoryData, loadTodayStatus]);

  const handleTabChange = (tabName) => {
    setSelectedHistoryRecord(null);
    activeTabRef.current = tabName;
    setActiveTab(tabName);
    loadHistoryData(tabName);
  };

  const openAttendanceDetails = useCallback((record) => {
    setSelectedHistoryRecord(record);
  }, []);

  const closeAttendanceDetails = useCallback(() => {
    setSelectedHistoryRecord(null);
  }, []);

  const recordAttemptLocationStage = useCallback((attempt, event) => {
    recordAttendanceLocationStage(attempt, event);
  }, []);

  const startAttendanceAttempt = useCallback((type) => {
    if (attendanceAttemptRef.current) {
      attendanceAttemptRef.current.cancelled = true;
    }

    const attempt = {
      id: attendanceAttemptSequenceRef.current + 1,
      type,
      cancelled: false,
      locationResolved: false,
      locationStages: {},
      emittedLocationStages: new Set(),
      timing: null,
      idempotencyKey: Crypto.randomUUID(),
      security: null,
    };
    attendanceAttemptSequenceRef.current = attempt.id;
    attendanceAttemptRef.current = attempt;

    return attempt;
  }, []);

  const startAttemptLocation = useCallback((attempt, { force = false } = {}) => {
    if (force) {
      attempt.locationPromise = null;
      attempt.foregroundLocationPromise = null;
      attempt.locationResolved = false;
    }
    attempt.locationPromise = getOrCreateAttemptLocationPromise(
      attempt,
      'locationPromise',
      () => getCurrentLocation({
        requestPermission: false,
        showAlerts: false,
        addressWaitMs: ATTENDANCE_ADDRESS_WAIT_MS,
        onStage: (event) => recordAttemptLocationStage(attempt, event),
      }).then((result) => {
        attempt.locationResolved = true;
        return result;
      })
    );
  }, [recordAttemptLocationStage]);

  const cancelAttendanceAttempt = useCallback((attempt = attendanceAttemptRef.current) => {
    if (attempt) attempt.cancelled = true;
    if (attendanceAttemptRef.current === attempt) attendanceAttemptRef.current = null;
  }, []);

  const resolveAttendanceLocation = useCallback(async (attempt) => {
    if (!attempt.locationPromise) startAttemptLocation(attempt);
    const wasResolvedAtContinue = attempt.locationResolved;
    let result = await attempt.locationPromise;

    if (attempt.cancelled || attendanceAttemptRef.current !== attempt) {
      return { success: false, cancelled: true };
    }

    const isFreshAndUsable = isUsableAttendanceLocation(result, {
      maxAgeMs: ATTENDANCE_LOCATION_MAX_AGE_MS,
      maxAccuracyMeters: 200,
    });

    if (isFreshAndUsable) {
      attempt.timing?.mark('location-ready', {
        source: wasResolvedAtContinue ? 'prefetched' : 'prefetch-in-flight',
      });
      return result;
    }

    if (TERMINAL_LOCATION_FAILURE_CODES.has(result?.code)) {
      Alert.alert(
        result.code === 'MOCK_LOCATION_DETECTED' ? 'Location Not Trusted' : 'Location Required',
        result.message || 'Your current location could not be trusted for attendance.'
      );
      return result;
    }

    attempt.timing?.mark('location-fallback', {
      reason: result.code || (result.success ? 'stale-or-unusable' : 'prefetch-failed'),
    });
    result = await getOrCreateAttemptLocationPromise(
      attempt,
      'foregroundLocationPromise',
      () => getCurrentLocation({
        requestPermission: true,
        showAlerts: true,
        addressWaitMs: ATTENDANCE_ADDRESS_WAIT_MS,
        onStage: (event) => recordAttemptLocationStage(attempt, event),
      })
    );

    if (attempt.cancelled || attendanceAttemptRef.current !== attempt) {
      return { success: false, cancelled: true };
    }

    if (result.success) {
      attempt.timing?.mark('location-ready', { source: 'foreground' });
    }
    return result;
  }, [recordAttemptLocationStage, startAttemptLocation]);

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await Promise.all([
        loadTodayStatus({ silent: true }),
        loadHistoryData(activeTab, { silent: true }),
        loadAttendanceSettings({ silent: true }),
        loadFaceProfileStatus({ silent: true }),
      ]);
      setCurrentTime(new Date());
      clearExpiredAttendanceMutationGuard(new Date());
    } finally {
      setIsRefreshing(false);
    }
  }, [activeTab, clearExpiredAttendanceMutationGuard, loadAttendanceSettings, loadFaceProfileStatus, loadHistoryData, loadTodayStatus]);

  const launchAttendanceCamera = useCallback((type, existingAttempt = null) => {
    const attempt = existingAttempt || startAttendanceAttempt(type);
    if (Platform.OS !== 'android' && !attempt.locationPromise) {
      startAttemptLocation(attempt);
    }
    setCameraMode(faceProfileStatus?.allowAlternativeAttendance ? 'manual' : 'verification');
    setBiometricPhase(BIOMETRIC_PHASE.DETECTING);
    setSelfieFlowType(type);
  }, [faceProfileStatus?.allowAlternativeAttendance, startAttendanceAttempt, startAttemptLocation]);

  const prepareAttendanceSecurityAndLaunch = useCallback(async (type) => {
    if (Platform.OS !== 'android') {
      launchAttendanceCamera(type);
      return;
    }
    if (attendanceAttemptRef.current && !attendanceAttemptRef.current.cancelled) return;

    const attempt = startAttendanceAttempt(type);
    const isCurrent = () => !attempt.cancelled && attendanceAttemptRef.current === attempt;
    type === 'checkin' ? setIsCheckingIn(true) : setIsCheckingOut(true);
    setAttendanceSubmissionStage('security');
    try {
      const result = await authorizeAttendanceSecurity({
        attendanceType: type,
        getValidatedLocation: () => resolveAttendanceLocation(attempt),
        isCurrent,
      });
      if (!isCurrent()) return;
      if (!result.success) {
        cancelAttendanceAttempt(attempt);
        attendanceFlowLockRef.current = false;
        setBiometricPhase(BIOMETRIC_PHASE.IDLE);
        if (!result.cancelled) {
          Alert.alert('Attendance Verification Failed', result.message || 'Unable to verify this attendance attempt. Please try again.');
        }
        return;
      }
      attempt.security = result.security;
      launchAttendanceCamera(type, attempt);
    } catch {
      if (isCurrent()) {
        cancelAttendanceAttempt(attempt);
        attendanceFlowLockRef.current = false;
        setBiometricPhase(BIOMETRIC_PHASE.IDLE);
        Alert.alert('Attendance Verification Failed', 'Unable to verify this attendance attempt. Please try again.');
      }
    } finally {
      type === 'checkin' ? setIsCheckingIn(false) : setIsCheckingOut(false);
      setAttendanceSubmissionStage('');
    }
  }, [cancelAttendanceAttempt, launchAttendanceCamera, resolveAttendanceLocation, startAttendanceAttempt]);

  const beginFaceAttendance = useCallback(async (type) => {
    if (faceStatusError || !faceProfileStatus) {
      Alert.alert(
        'Face Status Unavailable',
        faceStatusError || 'Refresh attendance before trying again.'
      );
      return;
    }
    if (faceProfileStatus.isRevoked) {
      Alert.alert('Face Profile Revoked', 'Contact HR or Admin before marking attendance.');
      return;
    }
    if (faceProfileStatus.requiresRegistration || faceProfileStatus.requiresReRegistration) {
      setHasBiometricConsent(false);
      setIsRegistrationConsentVisible(true);
      setBiometricPhase(BIOMETRIC_PHASE.CONSENT);
      return;
    }
    if (attendanceFlowLockRef.current) return;
    attendanceFlowLockRef.current = true;
    try {
      const permission = await getLocationPermissionStatus();
      if (permission?.status === 'granted') {
        await prepareAttendanceSecurityAndLaunch(type);
        return;
      }

      setBiometricPhase(BIOMETRIC_PHASE.PERMISSION);
      setLocationPermissionRequest({
        type,
        canAskAgain: permission?.canAskAgain !== false,
        message: '',
      });
    } catch {
      setBiometricPhase(BIOMETRIC_PHASE.PERMISSION);
      setLocationPermissionRequest({
        type,
        canAskAgain: true,
        message: 'Location permission status could not be checked. Please try again.',
      });
    }
  }, [faceProfileStatus, faceStatusError, prepareAttendanceSecurityAndLaunch]);

  const cancelLocationPermission = useCallback(() => {
    setLocationPermissionRequest(null);
    setIsRequestingLocationPermission(false);
    setBiometricPhase(BIOMETRIC_PHASE.IDLE);
    attendanceFlowLockRef.current = false;
  }, []);

  const continueLocationPermission = useCallback(async () => {
    const request = locationPermissionRequest;
    if (!request || isRequestingLocationPermission) return;
    setIsRequestingLocationPermission(true);
    try {
      const permission = await requestLocationPermission();
      if (permission?.status !== 'granted') {
        setLocationPermissionRequest((current) => current ? {
          ...current,
          canAskAgain: permission?.canAskAgain !== false,
          message: 'Location access is required to mark attendance.',
        } : current);
        return;
      }
      setLocationPermissionRequest(null);
      await prepareAttendanceSecurityAndLaunch(request.type);
    } catch {
      setLocationPermissionRequest((current) => current ? {
        ...current,
        message: 'Location permission could not be requested. Please try again.',
      } : current);
    } finally {
      setIsRequestingLocationPermission(false);
    }
  }, [isRequestingLocationPermission, locationPermissionRequest, prepareAttendanceSecurityAndLaunch]);

  useEffect(() => {
    if (!locationPermissionRequest || locationPermissionRequest.canAskAgain) return undefined;
    const subscription = AppState.addEventListener('change', async (nextState) => {
      if (nextState !== 'active') return;
      const permission = await getLocationPermissionStatus();
      if (permission?.status === 'granted' && locationPermissionRequest) {
        const { type } = locationPermissionRequest;
        setLocationPermissionRequest(null);
        prepareAttendanceSecurityAndLaunch(type);
      }
    });
    return () => subscription.remove();
  }, [locationPermissionRequest, prepareAttendanceSecurityAndLaunch]);

  const handleCheckInPress = async () => {
    const now = new Date();
    const configuredStartTime =
      attendanceSettings?.checkInStartTime || DEFAULT_CHECK_IN_START_TIME;

    // Device time gates the UI, but backend validation remains authoritative.
    if (isBeforeConfiguredTime(now, configuredStartTime)) {
      Alert.alert(
        'Check-In Restricted',
        `Check-in opens at ${formatBackendTime12h(configuredStartTime) || '8:55 AM'}.`
      );
      return;
    }

    if (isCheckedIn) {
      Alert.alert('Already Checked In', 'You have already checked in for today.');
      return;
    }

    beginFaceAttendance('checkin');
  };

  const handleCheckOutPress = async () => {
    if (!isCheckedIn) {
      Alert.alert('Check-In Required', 'You must check in first before checking out.');
      return;
    }
    if (isCheckedOut) {
      Alert.alert('Already Checked Out', 'You have already checked out for today.');
      return;
    }

    beginFaceAttendance('checkout');
  };

  const startFaceRegistration = useCallback(() => {
    if (!hasBiometricConsent || attendanceFlowLockRef.current) return;
    attendanceFlowLockRef.current = true;
    setIsRegistrationConsentVisible(false);
    setCameraMode('registration');
    setBiometricPhase(BIOMETRIC_PHASE.DETECTING);
    setSelfieFlowType('registration');
  }, [hasBiometricConsent]);

  const handleSelfieCancel = useCallback(() => {
    setSelfieFlowType('');
    cancelAttendanceAttempt();
    attendanceFlowLockRef.current = false;
    setCameraMode('verification');
    setBiometricPhase(BIOMETRIC_PHASE.IDLE);
  }, [cancelAttendanceAttempt]);

  const resolveAttendanceSubmissionContext = useCallback(async (attempt, flowType) => {
    if (Platform.OS !== 'android') {
      const locationResult = await resolveAttendanceLocation(attempt);
      return locationResult.success ? { success: true, locationResult, securityFields: {} } : locationResult;
    }

    const hasFreshBoundLocation = isUsableAttendanceLocation(attempt.security?.locationResult, {
      maxAgeMs: ATTENDANCE_LOCATION_MAX_AGE_MS,
      maxAccuracyMeters: 200,
    });
    if (hasFreshBoundLocation && isSecurityAuthorizationUsable(attempt.security)) {
      const mutation = getAttendanceSecurityMutationFields(attempt);
      return {
        ...mutation,
        locationResult: attempt.security.locationResult,
        securityFields: mutation.fields,
      };
    }

    if (!hasFreshBoundLocation) startAttemptLocation(attempt, { force: true });
    const isCurrent = () => !attempt.cancelled && attendanceAttemptRef.current === attempt;
    const renewed = await authorizeAttendanceSecurity({
      attendanceType: flowType,
      getValidatedLocation: () => resolveAttendanceLocation(attempt),
      isCurrent,
    });
    if (!renewed.success) return renewed;
    attempt.security = renewed.security;
    const mutation = getAttendanceSecurityMutationFields(attempt);
    return {
      ...mutation,
      locationResult: renewed.security.locationResult,
      securityFields: mutation.fields,
    };
  }, [resolveAttendanceLocation, startAttemptLocation]);

  const handleSelfieConfirmed = useCallback(async (selfie, verificationId = '', explicitFlowType = '') => {
    const flowType = explicitFlowType || selfieFlowType;
    if (!flowType || !selfie?.uri) return;
    const existingAttempt = attendanceAttemptRef.current?.type === flowType
      ? attendanceAttemptRef.current
      : null;
    if (Platform.OS === 'android' && !existingAttempt) {
      removeAttendanceSelfie(selfie);
      attendanceFlowLockRef.current = false;
      Alert.alert('Attendance Verification Expired', 'Please start the attendance verification again.');
      return;
    }
    const attempt = existingAttempt || startAttendanceAttempt(flowType);
    const timing = attempt.timing || createAttendanceTiming(flowType, selfie, { attemptId: attempt.id });
    attachAttendanceLocationTiming(attempt, timing);
    setSelfieFlowType('');

    if (flowType === 'checkin') {
      setIsCheckingIn(true);
      setAttendanceSubmissionStage('location');
      setBiometricPhase(BIOMETRIC_PHASE.LOCATION);
      try {
        const context = await resolveAttendanceSubmissionContext(attempt, flowType);
        if (!context.success) {
          timing.mark(context.cancelled ? 'cancelled' : 'location-failed');
          removeAttendanceSelfie(selfie);
          cancelAttendanceAttempt(attempt);
          attendanceFlowLockRef.current = false;
          setBiometricPhase(BIOMETRIC_PHASE.IDLE);
          if (!context.cancelled && context.message) Alert.alert('Attendance Verification Failed', context.message);
          return;
        }

        setAttendanceSubmissionStage('submitting');
        setBiometricPhase(BIOMETRIC_PHASE.SUBMITTING);
        const res = await checkInAttendance(
          { ...context.locationResult.location, ...context.securityFields, selfie, verificationId },
          { onLifecycleEvent: createRequestLifecycleTiming(timing) }
        );
        if (res.success) {
          completeCheckInSuccess(res.data, selfie, res.message, () => timing.mark('refresh-complete'));
          timing.mark('confirmed-ui');
          cancelAttendanceAttempt(attempt);
          return;
        }

        const lowerMessage = String(res.message || '').toLowerCase();
        const outcomeUnknown =
          res.isOutcomeUnknown ||
          res.code === 'REQUEST_TIMEOUT' ||
          res.code === 'NETWORK_ERROR' ||
          Number(res.status) >= 500;

        if (lowerMessage.includes('already checked in') || outcomeUnknown) {
          timing.mark('reconciliation-start');
          const verification = await verifyCheckInRecorded();
          timing.mark('reconciliation-end', { confirmed: verification.confirmed });
          if (verification.confirmed) {
            completeCheckInSuccess(
              verification.record,
              selfie,
              'Your check-in was recorded.',
              () => timing.mark('refresh-complete')
            );
            timing.mark('confirmed-ui');
            cancelAttendanceAttempt(attempt);
            return;
          }
        }

        if (outcomeUnknown) {
          const pendingAttendance = { type: 'checkin', selfie };
          unconfirmedAttendanceRef.current = pendingAttendance;
          setUnconfirmedAttendance(pendingAttendance);
          Alert.alert(
            'Check-In Status Unconfirmed',
            'The server did not return a clear result. Verify attendance status before trying again.'
          );
          return;
        }

        timing.mark('request-failed', { status: res.status || null });
        removeAttendanceSelfie(selfie);
        cancelAttendanceAttempt(attempt);
        attendanceFlowLockRef.current = false;
        Alert.alert('Check-In Failed', res.message || 'Unable to check in. Please try again.');
      } finally {
        setIsCheckingIn(false);
        setAttendanceSubmissionStage('');
      }
      return;
    }

    setIsCheckingOut(true);
    setAttendanceSubmissionStage('location');
    setBiometricPhase(BIOMETRIC_PHASE.LOCATION);
    checkoutTimingRef.current = timing;
    lastCheckoutSelfieRef.current = selfie;
    setLastCheckoutSelfie(selfie);
    lastCheckoutVerificationIdRef.current = verificationId;
    setLastCheckoutVerificationId(verificationId);

    try {
      const context = await resolveAttendanceSubmissionContext(attempt, flowType);
      if (!context.success) {
        lastCheckoutSelfieRef.current = null;
        setLastCheckoutSelfie(null);
        lastCheckoutVerificationIdRef.current = '';
        setLastCheckoutVerificationId('');
        timing.mark(context.cancelled ? 'cancelled' : 'location-failed');
        removeAttendanceSelfie(selfie);
        checkoutTimingRef.current = null;
        cancelAttendanceAttempt(attempt);
        attendanceFlowLockRef.current = false;
        setBiometricPhase(BIOMETRIC_PHASE.IDLE);
        if (!context.cancelled && context.message) Alert.alert('Attendance Verification Failed', context.message);
        return;
      }

      setLastCapturedLocation(context.locationResult.location);
      setAttendanceSubmissionStage('submitting');
      setBiometricPhase(BIOMETRIC_PHASE.SUBMITTING);
      const res = await checkOutAttendance(
        { ...context.locationResult.location, ...context.securityFields, selfie, verificationId },
        { onLifecycleEvent: createRequestLifecycleTiming(timing) }
      );

      if (res.success) {
        completeReasonCheckoutSuccess(
          res.data,
          res.message || 'Your checkout was recorded.',
          () => timing.mark('refresh-complete')
        );
        timing.mark('confirmed-ui');
        checkoutTimingRef.current = null;
        cancelAttendanceAttempt(attempt);
        return;
      }

      if (res.requiresReason) {
        const continuedVerificationId =
          res.data?.verificationId ||
          res.data?.VerificationId ||
          res.data?.data?.verificationId ||
          verificationId;
        lastCheckoutVerificationIdRef.current = continuedVerificationId;
        setLastCheckoutVerificationId(continuedVerificationId);
        const continuedSecurityAttemptId =
          res.data?.securityAttemptId ||
          res.data?.SecurityAttemptId ||
          res.data?.data?.securityAttemptId;
        if (continuedSecurityAttemptId && !isMatchingSecurityAttempt(attempt, continuedSecurityAttemptId)) {
          removeAttendanceSelfie(selfie);
          cancelAttendanceAttempt(attempt);
          attendanceFlowLockRef.current = false;
          Alert.alert('Checkout Verification Failed', 'The checkout continuation did not match this attendance attempt. Please start again.');
          return;
        }
        // The 400 response does not expose the backend's extended expiry.
        attempt.continuationExpiresAt = Math.min(
          attempt.security?.authorizationExpiresAt || 0,
          Date.now() + (5 * 60 * 1000)
        );
        timing.mark('location-reason-required');
        setReasonSubmissionError('');
        setReasonSubmissionState(REASON_SUBMISSION_STATE.IDLE);
        setIsReasonModalVisible(true);
        return;
      }

      const lowerMessage = String(res.message || '').toLowerCase();
      const outcomeUnknown =
        res.isOutcomeUnknown ||
        res.code === 'REQUEST_TIMEOUT' ||
        res.code === 'NETWORK_ERROR' ||
        Number(res.status) >= 500;

      if (lowerMessage.includes('already checked out') || outcomeUnknown) {
        timing.mark('reconciliation-start');
        const verification = await verifyCheckoutRecorded();
        timing.mark('reconciliation-end', { confirmed: verification.confirmed });
        if (verification.confirmed) {
          completeReasonCheckoutSuccess(
            verification.record,
            'Your checkout was recorded.',
            () => timing.mark('refresh-complete')
          );
          timing.mark('confirmed-ui');
          checkoutTimingRef.current = null;
          cancelAttendanceAttempt(attempt);
          return;
        }
      }

      if (outcomeUnknown) {
        const pendingAttendance = { type: 'checkout', selfie };
        unconfirmedAttendanceRef.current = pendingAttendance;
        setUnconfirmedAttendance(pendingAttendance);
        Alert.alert(
          'Check-Out Status Unconfirmed',
          'The server did not return a clear result. Verify attendance status before trying again.'
        );
        return;
      }

      lastCheckoutSelfieRef.current = null;
      setLastCheckoutSelfie(null);
      lastCheckoutVerificationIdRef.current = '';
      setLastCheckoutVerificationId('');
      setLastCapturedLocation(null);
      timing.mark('request-failed', { status: res.status || null });
      removeAttendanceSelfie(selfie);
      checkoutTimingRef.current = null;
      cancelAttendanceAttempt(attempt);
      attendanceFlowLockRef.current = false;
      Alert.alert('Check-Out Failed', res.message || 'Unable to check out. Please try again.');
    } finally {
      setIsCheckingOut(false);
      setAttendanceSubmissionStage('');
    }
  }, [
    cancelAttendanceAttempt,
    completeCheckInSuccess,
    completeReasonCheckoutSuccess,
    resolveAttendanceLocation,
    resolveAttendanceSubmissionContext,
    selfieFlowType,
    startAttendanceAttempt,
    verifyCheckInRecorded,
    verifyCheckoutRecorded,
  ]);

  const handleBiometricCapture = useCallback(async ({ selfie, blinkCount, attemptId, blinkCompletedAt }) => {
    if (cameraMode === 'registration') {
      const timing = createAttendanceTiming('registration', selfie, {
        startedAt: blinkCompletedAt || Date.now(),
        attemptId,
      });
      timing.mark('registration-start');
      setBiometricPhase(BIOMETRIC_PHASE.REGISTERING);
      devBiometricStage('registration-start', { mode: 'registration', attemptId });
      const stage = await executeBiometricStage({
        mode: 'registration',
        selfie,
        blinkCount,
        consentAccepted: hasBiometricConsent,
        consentVersion: FACE_CONSENT_VERSION,
        register: registerFace,
      });
      const { result } = stage;
      devBiometricStage('registration-end', {
        mode: 'registration',
        attemptId,
        success: result.success === true,
      });
      timing.mark('registration-end', { status: result.status || null });
      if (!result.success) return result;

      setSelfieFlowType('');
      setCameraMode('verification');
      setHasBiometricConsent(false);
      attendanceFlowLockRef.current = false;
      removeAttendanceSelfie(selfie);
      loadFaceProfileStatus({ silent: true }).catch(() => undefined);
      timing.mark('success-ui');
      setBiometricPhase(BIOMETRIC_PHASE.SUCCESS);
      setBiometricSuccess({
        type: 'registration',
        title: 'Face setup complete',
        description: 'You can now use face verification for attendance.',
        action: 'Continue',
      });
      return { success: true };
    }

    const flowType = selfieFlowType;
    if (!flowType) return { success: false, message: 'Attendance attempt is no longer active.' };
    const attempt = attendanceAttemptRef.current;
    const timing = attempt?.timing || createAttendanceTiming(flowType, selfie, {
      startedAt: blinkCompletedAt || Date.now(),
      attemptId,
    });
    if (attempt) {
      attachAttendanceLocationTiming(attempt, timing);
    }
    timing.mark('verification-start');
    setBiometricPhase(BIOMETRIC_PHASE.VERIFYING);
    devBiometricStage('verification-start', { mode: flowType, attemptId });
    const stage = await executeBiometricStage({
      mode: 'verification',
      flowType,
      selfie,
      blinkCount,
      verify: verifyFace,
      onVerified: (verificationId) => {
        handleSelfieConfirmed(selfie, verificationId, flowType);
      },
    });
    const verification = stage.result;
    devBiometricStage('verification-end', {
      mode: flowType,
      attemptId,
      success: verification.success === true,
      hasVerificationId: Boolean(verification.verificationId),
    });
    timing.mark('verification-end', { status: verification.status || null });
    if (!stage.continuedToAttendance) {
      return verification.success
        ? { success: false, message: 'Face verification did not return a valid attendance ticket.' }
        : verification;
    }
    return { success: true };
  }, [
    cameraMode,
    handleSelfieConfirmed,
    hasBiometricConsent,
    loadFaceProfileStatus,
    selfieFlowType,
  ]);

  const handleVerifyAttendanceStatus = useCallback(async () => {
    const pending = unconfirmedAttendanceRef.current;
    if (!pending || isVerifyingAttendance) return;
    const timing = pending.type === 'checkout'
      ? checkoutTimingRef.current
      : attendanceAttemptRef.current?.timing;
    setIsVerifyingAttendance(true);

    try {
      timing?.mark('reconciliation-start');
      const verification = pending.type === 'checkout'
        ? await verifyCheckoutRecorded()
        : await verifyCheckInRecorded();
      timing?.mark('reconciliation-end', { confirmed: verification.confirmed });

      if (verification.confirmed) {
        if (pending.type === 'checkout') {
          completeReasonCheckoutSuccess(
            verification.record,
            'Your checkout was recorded.',
            () => timing?.mark('refresh-complete')
          );
        } else {
          completeCheckInSuccess(
            verification.record,
            pending.selfie,
            'Your check-in was recorded.',
            () => timing?.mark('refresh-complete')
          );
        }
        timing?.mark('confirmed-ui');
        return;
      }

      Alert.alert(
        'Attendance Status Still Unconfirmed',
        'The attendance record is not yet visible. Please check your connection and verify again before retrying.'
      );
    } finally {
      setIsVerifyingAttendance(false);
    }
  }, [completeCheckInSuccess, completeReasonCheckoutSuccess, isVerifyingAttendance, verifyCheckInRecorded, verifyCheckoutRecorded]);

  const handleSubmitLocationReason = async () => {
    if (
      reasonSubmissionState === REASON_SUBMISSION_STATE.UNCONFIRMED ||
      reasonSubmissionState === REASON_SUBMISSION_STATE.VERIFYING ||
      reasonSubmissionLockRef.current ||
      isSubmittingReason
    ) {
      return;
    }

    if (isCheckedOut) {
      setIsReasonModalVisible(false);
      setLocationReason('');
      setLastCapturedLocation(null);
      const completedSelfie = lastCheckoutSelfieRef.current;
      lastCheckoutSelfieRef.current = null;
      setLastCheckoutSelfie(null);
      lastCheckoutVerificationIdRef.current = '';
      setLastCheckoutVerificationId('');
      await removeAttendanceSelfie(completedSelfie);
      checkoutTimingRef.current?.mark('already-confirmed');
      checkoutTimingRef.current = null;
      if (attendanceAttemptRef.current) {
        attendanceAttemptRef.current.cancelled = true;
        attendanceAttemptRef.current = null;
      }
      attendanceFlowLockRef.current = false;
      setReasonSubmissionError('');
      setReasonSubmissionState(REASON_SUBMISSION_STATE.COMPLETED);
      Alert.alert('Already Checked Out', 'Your checkout has already been recorded.');
      return;
    }

    const trimmedReason = locationReason.trim();

    if (!trimmedReason || trimmedReason.length < 10) {
      Alert.alert('Reason Too Short', 'Please provide a detailed reason (minimum 10 characters).');
      return;
    }

    if (!lastCapturedLocation) {
      Alert.alert(
        'Location Required',
        'Your checkout location is unavailable. Close this message and try Check Out again.'
      );
      return;
    }

    if (!lastCheckoutSelfie?.uri) {
      Alert.alert(
        'Selfie Required',
        'The checkout selfie is unavailable. Close this message and start Check Out again.'
      );
      return;
    }

    const continuationAttempt = attendanceAttemptRef.current;
    const continuationSecurity = Platform.OS === 'android'
      ? getAttendanceSecurityMutationFields(continuationAttempt, { allowContinuation: true })
      : { success: true, fields: {} };
    if (continuationAttempt?.type !== 'checkout' || !continuationSecurity.success) {
      Alert.alert('Checkout Verification Expired', 'Please close this message and start Check Out again.');
      return;
    }

    reasonSubmissionLockRef.current = true;
    setReasonSubmissionState(REASON_SUBMISSION_STATE.SUBMITTING);
    setIsSubmittingReason(true);
    setReasonSubmissionError('');

    const payload = {
      ...lastCapturedLocation,
      selfie: lastCheckoutSelfie,
      locationChangeReason: trimmedReason,
      verificationId: lastCheckoutVerificationId,
      ...continuationSecurity.fields,
    };
    const timing =
      checkoutTimingRef.current || createAttendanceTiming('checkout', lastCheckoutSelfie, {
        attemptId: attendanceAttemptRef.current?.id || null,
      });
    checkoutTimingRef.current = timing;
    timing.mark('reason-submit');

    let shouldReleaseLock = true;

    try {
      const res = await checkOutAttendance(payload, {
        onLifecycleEvent: createRequestLifecycleTiming(timing, 'reason-post'),
      });

      if (res.success) {
        shouldReleaseLock = false;
        completeReasonCheckoutSuccess(
          res.data,
          'Your location reason and checkout were recorded.',
          () => timing.mark('refresh-complete')
        );
        timing.mark('confirmed-ui');
        return;
      }

      if (
        res.code === 'SESSION_EXPIRED' ||
        res.code === 'TICKET_REUSED' ||
        res.code === 'SECURITY_AUTHORIZATION_EXPIRED' ||
        res.code === 'SECURITY_AUTHORIZATION_REUSED'
      ) {
        const expiredSelfie = lastCheckoutSelfieRef.current;
        lastCheckoutSelfieRef.current = null;
        setLastCheckoutSelfie(null);
        lastCheckoutVerificationIdRef.current = '';
        setLastCheckoutVerificationId('');
        await removeAttendanceSelfie(expiredSelfie);
        timing.mark('session-expired', { status: res.status || 401 });
        checkoutTimingRef.current = null;
        if (attendanceAttemptRef.current) {
          attendanceAttemptRef.current.cancelled = true;
          attendanceAttemptRef.current = null;
        }
        attendanceFlowLockRef.current = false;
        setIsReasonModalVisible(false);
        setLocationReason('');
        setLastCapturedLocation(null);
        Alert.alert(
          'Face Verification Expired',
          'Please verify your face again before submitting check-out.'
        );
        shouldReleaseLock = false;
        return;
      }

      const lowerMessage = String(res.message || '').toLowerCase();
      const alreadyCheckedOut =
        lowerMessage.includes('already checked out') ||
        lowerMessage.includes('checkout already completed') ||
        lowerMessage.includes('attendance already checked out');

      if (alreadyCheckedOut) {
        timing.mark('reconciliation-start');
        const reconciled = await reconcileAlreadyCheckedOut();
        timing.mark('reconciliation-end', { confirmed: reconciled });
        if (reconciled) {
          shouldReleaseLock = false;
          return;
        }
      }

      const outcomeUnknown =
        res.isOutcomeUnknown ||
        res.code === 'REQUEST_TIMEOUT' ||
        res.code === 'NETWORK_ERROR' ||
        Number(res.status) >= 500 ||
        lowerMessage.includes('timed out');

      if (outcomeUnknown) {
        shouldReleaseLock = false;
        setReasonSubmissionState(REASON_SUBMISSION_STATE.VERIFYING);
        setIsSubmittingReason(false);
        setIsVerifyingReasonSubmission(true);
        timing.mark('reconciliation-start');
        const verification = await verifyCheckoutRecorded();
        timing.mark('reconciliation-end', { confirmed: verification.confirmed });
        setIsVerifyingReasonSubmission(false);

        if (verification.confirmed) {
          shouldReleaseLock = false;
          completeReasonCheckoutSuccess(
            verification.record,
            'Checkout was completed successfully.',
            () => timing.mark('refresh-complete')
          );
          timing.mark('confirmed-ui');
          return;
        }

        setReasonSubmissionError(
          'Checkout status could not be confirmed. Refresh attendance before attempting checkout again.'
        );
        setReasonSubmissionState(REASON_SUBMISSION_STATE.UNCONFIRMED);
        Alert.alert(
          'Checkout Status Unconfirmed',
          'The server did not return a clear result. Refresh checkout status before attempting checkout again.'
        );
        return;
      }

      setReasonSubmissionError(res.message || 'Failed to submit location reason. Please try again.');
      timing.mark('request-failed', { status: res.status || null });
      Alert.alert('Submission Failed', res.message || 'Failed to submit location reason. Please try again.');
    } finally {
      if (shouldReleaseLock) {
        releaseReasonSubmissionLock();
      }
    }
  };

  const todayFormatted = new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  const currentStatus = getCurrentStatusMeta(isCheckedIn, isCheckedOut);

  const attendanceSummary = useMemo(() => {
    const summary = {
      present: 0,
      late: 0,
      leave: 0,
      absent: 0,
      total: historyList.length,
    };

    historyList.forEach((record) => {
      const status = (record.status || record.attendanceStatus || '').toLowerCase();
      if (status.includes('present')) summary.present += 1;
      if (status.includes('late')) summary.late += 1;
      if (status.includes('leave') || status.includes('half') || status.includes('loss')) summary.leave += 1;
      if (status.includes('absent')) summary.absent += 1;
    });

    return summary;
  }, [historyList]);

  const renderMetric = (label, value, icon, toneColor = colors.primary) => (
    <View style={styles.metricTile}>
      <View style={styles.metricHeader}>
        <Ionicons name={icon} size={16} color={toneColor} />
        <Text style={styles.metricLabel}>{label}</Text>
      </View>
      <Text style={styles.metricValue} numberOfLines={1}>{value || '--'}</Text>
    </View>
  );

  const renderSummaryItem = (label, value, icon, styleName, textColor, isTotal = false) => (
    <View style={[styles.summaryItem, styles[styleName], isTotal && styles.summaryItemTotal]}>
      <View style={styles.summaryIconRow}>
        <Ionicons
          name={icon}
          size={15}
          color={textColor}
        />
        <Text
          style={[styles.summaryLabel, { color: textColor }]}
          numberOfLines={1}
          ellipsizeMode="tail"
        >
          {label}
        </Text>
      </View>
      <Text style={[styles.summaryValue, isTotal && styles.summaryValueTotal, { color: textColor }]}>
        {value}
      </Text>
    </View>
  );

  const renderHistoryItem = ({ item }) => {
    const {
      dayName,
      dateVal,
      inVal,
      outVal,
      hoursVal,
      statusVal,
      statusLabel,
    } = getHistoryRecordDisplayValues(item);
    const badgeStyle = getStatusBadgeStyle(statusVal);

    return (
      <TouchableOpacity
        style={styles.historyRow}
        onPress={() => openAttendanceDetails(item)}
        activeOpacity={0.82}
        accessibilityRole="button"
        accessibilityLabel={`View attendance details for ${dayName}, ${dateVal}`}
      >
        <View style={styles.historyDate}>
          <Text style={styles.historyDay} numberOfLines={1}>{dayName}</Text>
          <Text style={styles.historySubText} numberOfLines={1}>{dateVal}</Text>
        </View>
        <View style={styles.historyTimes}>
          <Text style={styles.historyTimeText}>In {inVal}</Text>
          <Text style={styles.historyTimeText}>Out {outVal}</Text>
        </View>
        <View style={styles.historyTrailing}>
          <Text style={styles.historyHours}>{hoursVal}</Text>
          <View style={[styles.statusBadge, { backgroundColor: badgeStyle.bg }]}>
            <Text style={[styles.statusBadgeText, { color: badgeStyle.color }]} numberOfLines={1}>
              {statusLabel}
            </Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  const renderAttendanceDetailsModal = () => {
    const record = selectedHistoryRecord;
    const {
      dayName,
      dateVal,
      inVal,
      outVal,
      hoursVal,
      statusLabel,
    } = getHistoryRecordDisplayValues(record || {});

    return (
      <Modal
        visible={Boolean(record)}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={closeAttendanceDetails}
      >
        <View style={styles.attendanceDetailsOverlay}>
          <View style={[styles.attendanceDetailsCard, { width: Math.min(width - spacing.xl * 2, 460) }]}>
            <View style={styles.attendanceDetailsHeader}>
              <Text style={styles.attendanceDetailsTitle}>Attendance Details</Text>
              <TouchableOpacity
                style={styles.attendanceDetailsCloseButton}
                onPress={closeAttendanceDetails}
                activeOpacity={0.78}
                accessibilityRole="button"
                accessibilityLabel="Close attendance details"
              >
                <Ionicons name="close" size={21} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              contentContainerStyle={styles.attendanceDetailsBody}
              showsVerticalScrollIndicator={false}
            >
              <AttendanceDetailRow icon="calendar-outline" label="Day" value={dayName} />
              <AttendanceDetailRow icon="calendar-number-outline" label="Date" value={dateVal} />
              <AttendanceDetailRow icon="log-in-outline" label="Check In" value={inVal} />
              <AttendanceDetailRow icon="log-out-outline" label="Check Out" value={outVal} />
              <AttendanceDetailRow icon="timer-outline" label="Working Hours" value={hoursVal} />
              <AttendanceDetailRow icon="information-circle-outline" label="Status" value={statusLabel} />
            </ScrollView>
          </View>
        </View>
      </Modal>
    );
  };

  const listHeader = (
    <Animated.View style={{ opacity: fadeAnim, transform: [{ translateY: slideAnim }] }}>
      <View style={styles.heroCard}>
        <View style={styles.heroTopRow}>
          <View>
            <Text style={styles.eyebrow}>TODAY</Text>
            <Text style={styles.dateText}>{todayFormatted}</Text>
          </View>
          <View style={[styles.currentBadge, { backgroundColor: currentStatus.bg }]}>
            {isCheckedIn && !isCheckedOut && (
              <Animated.View style={[styles.liveDot, { transform: [{ scale: pulseAnim }] }]} />
            )}
            {!!currentStatus.icon && (
              <Ionicons name={currentStatus.icon} size={15} color={currentStatus.color} />
            )}
            <Text style={[styles.currentBadgeText, { color: currentStatus.color }]}>
              {currentStatus.label}
            </Text>
          </View>
        </View>

        <View style={styles.heroStatusRow}>
          <View style={styles.statusCopy}>
            <Text style={styles.heroTitle}>
              {isCheckedOut ? 'Workday completed' : isCheckedIn ? 'You are checked in' : 'Ready for attendance'}
            </Text>
            <Text style={styles.heroSubtitle}>
              {attendanceSubtitle}
            </Text>
            <View style={[
              styles.faceStatusNotice,
              faceProfileStatus?.isActive && styles.faceStatusNoticeActive,
              faceProfileStatus?.allowAlternativeAttendance && styles.faceStatusNoticeAlternative,
            ]}>
              <View style={[
                styles.faceStatusIcon,
                faceProfileStatus?.isActive && styles.faceStatusIconActive,
              ]}>
                <Ionicons
                  name={faceProfileStatus?.isActive ? 'shield-checkmark' : 'scan-outline'}
                  size={20}
                  color={faceProfileStatus?.isActive ? colors.success : colors.warning}
                />
              </View>
              <View style={styles.faceStatusCopy}>
                <Text style={styles.faceStatusTitle}>
                  {isLoadingFaceStatus
                    ? 'Checking face verification'
                    : faceStatusError
                      ? 'Face status unavailable'
                      : faceProfileStatus?.isRevoked
                        ? 'Face profile revoked'
                        : faceProfileStatus?.requiresReRegistration
                          ? 'Update face verification'
                          : faceProfileStatus?.requiresRegistration
                            ? 'Set up face verification'
                          : faceProfileStatus?.allowAlternativeAttendance
                            ? 'Alternative attendance approved'
                            : 'Face verification active'}
                </Text>
                <Text style={styles.faceStatusText}>
                  {faceStatusError || (faceProfileStatus?.allowAlternativeAttendance
                    ? 'Your HR-approved alternative attendance method is enabled.'
                    : faceProfileStatus?.isActive
                      ? 'Blink twice to verify your identity when marking attendance.'
                      : faceProfileStatus?.requiresReRegistration
                        ? 'Update your face profile before your next check-in or check-out.'
                        : faceProfileStatus?.requiresRegistration
                          ? 'Register once for quick, secure check-ins and check-outs.'
                        : 'Register your face once for secure attendance.')}
                </Text>
              </View>
              {!isLoadingFaceStatus && !faceStatusError && !faceProfileStatus?.isRevoked &&
              (faceProfileStatus?.requiresRegistration || faceProfileStatus?.requiresReRegistration) ? (
                <TouchableOpacity
                  style={styles.faceStatusAction}
                  onPress={() => { setHasBiometricConsent(false); setIsRegistrationConsentVisible(true); }}
                  accessibilityRole="button"
                >
                  <Text style={styles.faceStatusActionText}>
                    {faceProfileStatus?.requiresReRegistration ? 'Update Face' : 'Set Up'}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
            {!!attendanceSettingsError && (
              <View style={styles.settingsNotice}>
                <Ionicons name="alert-circle-outline" size={15} color={colors.warning} />
                <Text style={styles.settingsNoticeText} numberOfLines={2}>
                  {attendanceSettingsError}
                </Text>
              </View>
            )}
            {!!todayError && (
              <View style={styles.settingsNotice}>
                <Ionicons name="refresh-circle-outline" size={15} color={colors.warning} />
                <Text style={styles.settingsNoticeText} numberOfLines={2}>
                  {todayError}
                </Text>
              </View>
            )}
            {!!unconfirmedAttendance && (
              <View style={styles.unconfirmedNotice}>
                <Ionicons name="shield-checkmark-outline" size={18} color={colors.warning} />
                <View style={styles.unconfirmedCopy}>
                  <Text style={styles.unconfirmedTitle}>Attendance status needs verification</Text>
                  <Text style={styles.unconfirmedText}>Do not submit again until the current status is confirmed.</Text>
                </View>
                <TouchableOpacity
                  style={styles.verifyStatusButton}
                  onPress={handleVerifyAttendanceStatus}
                  disabled={isVerifyingAttendance}
                  accessibilityRole="button"
                  accessibilityLabel="Verify attendance status"
                >
                  {isVerifyingAttendance ? (
                    <ActivityIndicator color={colors.primary} size="small" />
                  ) : (
                    <Text style={styles.verifyStatusText}>Verify</Text>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>

        <View style={styles.metricsGrid}>
          {renderMetric('Check in', checkInTime, 'log-in-outline', colors.success)}
          {renderMetric('Check out', checkOutTime, 'log-out-outline', colors.info)}
          {renderMetric('Duration', totalHours, 'timer-outline', colors.primary)}
        </View>

        <View style={styles.actionRow}>
          <TouchableOpacity
            style={[
              styles.actionButton,
              styles.checkInButton,
              isCheckInDisabled && styles.actionDisabled,
            ]}
            onPress={handleCheckInPress}
            disabled={isCheckInDisabled}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Check in"
            accessibilityState={{ disabled: isCheckInDisabled }}
          >
            {isCheckingIn ? (
              <ActivityIndicator color={colors.white} size="small" />
            ) : (
              <>
                <Ionicons name="log-in-outline" size={18} color={colors.white} />
                <Text style={styles.actionButtonText}>Check In</Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.actionButton,
              styles.checkOutButton,
              isCheckOutDisabled && styles.actionDisabled,
            ]}
            onPress={handleCheckOutPress}
            disabled={isCheckOutDisabled}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Check out"
            accessibilityState={{ disabled: isCheckOutDisabled }}
          >
            {isCheckingOut ? (
              <ActivityIndicator color={colors.white} size="small" />
            ) : (
              <>
                <Ionicons name="log-out-outline" size={18} color={colors.white} />
                <Text style={styles.actionButtonText}>Check Out</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {historyList.length > 0 && (
        <View style={styles.summaryCard}>
          <Text style={styles.sectionTitle}>Attendance Summary</Text>
          <View style={styles.summaryGrid}>
            {renderSummaryItem('Present', attendanceSummary.present, 'checkmark-circle-outline', 'summaryPresent', colors.attendance.summaryPresentText)}
            {renderSummaryItem('Late', attendanceSummary.late, 'time-outline', 'summaryLate', colors.attendance.summaryLateText)}
            {renderSummaryItem('Leave', attendanceSummary.leave, 'calendar-outline', 'summaryLeave', colors.attendance.summaryLeaveText)}
            {renderSummaryItem('Absent', attendanceSummary.absent, 'close-circle-outline', 'summaryAbsent', colors.attendance.summaryAbsentText)}
            {renderSummaryItem('Total', attendanceSummary.total, 'layers-outline', 'summaryTotal', colors.attendance.summaryTotalText, true)}
          </View>
        </View>
      )}

      <View style={styles.historyHeader}>
        <View>
          <Text style={styles.sectionTitle}>Attendance History</Text>
          <Text style={styles.sectionSubtitle}>Review records by period</Text>
        </View>
      </View>

      <View style={styles.filterPillContainer}>
        {['Week', 'Last Week', 'Month', 'Last Month'].map((tab) => {
          const isActive = activeTab === tab;
          return (
            <TouchableOpacity
              key={tab}
              style={[styles.filterPill, isActive && styles.activeFilterPill]}
              onPress={() => handleTabChange(tab)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Show ${tab} attendance`}
            >
              <Text style={[styles.filterPillText, isActive && styles.activeFilterPillText, isSmallDevice && styles.filterPillTextSmall]}>
                {tab}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {isLoadingHistory && (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={styles.loadingText}>Loading history records...</Text>
        </View>
      )}
      {!!historyError && (
        <View style={styles.historyErrorBox}>
          <Ionicons name="alert-circle-outline" size={18} color={colors.warning} />
          <Text style={styles.historyErrorText}>{historyError}</Text>
        </View>
      )}
    </Animated.View>
  );

  return (
    <View style={styles.container}>
      <FlatList
        data={isLoadingHistory ? [] : historyList}
        keyExtractor={(item, index) => String(item.id || item.attendanceId || `${item.date || item.attendanceDate || 'record'}-${index}`)}
        renderItem={renderHistoryItem}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={!isLoadingHistory ? (
          <View style={styles.emptyState}>
            <Ionicons name="calendar-clear-outline" size={28} color={colors.placeholder} />
            <Text style={styles.emptyTitle}>No attendance records</Text>
            <Text style={styles.emptyText}>Pull down to refresh or choose another period.</Text>
          </View>
        ) : null}
        contentContainerStyle={[
          styles.listContent,
          { paddingHorizontal: horizontalPadding },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        }
      />

      <AttendanceSelfieCamera
        visible={Boolean(selfieFlowType)}
        type={selfieFlowType}
        mode={cameraMode}
        onCancel={handleSelfieCancel}
        onConfirm={handleSelfieConfirmed}
        onBiometricCapture={handleBiometricCapture}
      />

      <Modal
        visible={isRegistrationConsentVisible}
        transparent
        animationType="slide"
        onRequestClose={() => { setIsRegistrationConsentVisible(false); setBiometricPhase(BIOMETRIC_PHASE.IDLE); }}
      >
        <View style={styles.consentOverlay}>
          <SafeAreaView style={styles.consentCard} edges={['bottom']}>
            <View style={styles.sheetHandle} />
            <View style={styles.consentHeader}>
              <View style={styles.consentIcon}><Ionicons name="scan-outline" size={24} color={colors.primary} /></View>
              <View style={styles.consentTitleCopy}>
                <Text style={styles.consentTitle}>Set up face verification</Text>
                <Text style={styles.consentSubtitle}>Blink twice to securely save your attendance face profile.</Text>
              </View>
              <TouchableOpacity style={styles.consentClose} onPress={() => { setIsRegistrationConsentVisible(false); setBiometricPhase(BIOMETRIC_PHASE.IDLE); }} accessibilityRole="button" accessibilityLabel="Close face registration"><Ionicons name="close" size={20} color={colors.textPrimary} /></TouchableOpacity>
            </View>
            <ScrollView style={styles.consentScroll} contentContainerStyle={styles.consentScrollContent} showsVerticalScrollIndicator={false}>
              <View style={styles.consentSteps}>
                <View style={styles.consentStep}><View style={styles.stepNumber}><Text style={styles.stepNumberText}>1</Text></View><Text style={styles.stepText}>Blink twice</Text></View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                <View style={styles.consentStep}><View style={styles.stepNumber}><Text style={styles.stepNumberText}>2</Text></View><Text style={styles.stepText}>Save face profile</Text></View>
              </View>
              <View style={styles.privacyNotice}>
                <Text style={styles.privacyNoticeTitle}>Your biometric privacy</Text>
                <Text style={styles.privacyBullet}>We capture and store one selfie to create your face profile for attendance verification. A selfie is also captured and stored when you check in or check out.</Text>
                <Text style={styles.privacyBullet}>The live camera preview is used only for face alignment and blink detection. Video is not recorded or stored. Contact HR if you need an alternative attendance option.</Text>
                <TouchableOpacity style={styles.consentCheckboxRow} onPress={() => setHasBiometricConsent((value) => !value)} accessibilityRole="checkbox" accessibilityState={{ checked: hasBiometricConsent }}>
                  <Ionicons name={hasBiometricConsent ? 'checkbox' : 'square-outline'} size={23} color={hasBiometricConsent ? colors.primary : colors.textSecondary} />
                  <Text style={styles.consentCheckboxText}>I consent to the capture, storage and use of my facial images for face registration and attendance verification.</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.consentActions}>
                <TouchableOpacity style={[styles.consentStart, !hasBiometricConsent && styles.actionDisabled]} onPress={startFaceRegistration} disabled={!hasBiometricConsent}><Text style={styles.consentStartText}>Start verification</Text></TouchableOpacity>
                <TouchableOpacity style={styles.consentCancel} onPress={() => { setIsRegistrationConsentVisible(false); setBiometricPhase(BIOMETRIC_PHASE.IDLE); }}><Text style={styles.consentCancelText}>Not now</Text></TouchableOpacity>
              </View>
            </ScrollView>
          </SafeAreaView>
        </View>
      </Modal>

      <Modal visible={Boolean(locationPermissionRequest)} transparent animationType="slide" onRequestClose={cancelLocationPermission}>
        <View style={styles.consentOverlay}>
          <SafeAreaView style={styles.permissionSheet} edges={['bottom']}>
            <View style={styles.sheetHandle} />
            <View style={styles.permissionSheetIcon}><Ionicons name="location-outline" size={26} color={colors.primary} /></View>
            <Text style={styles.permissionSheetTitle}>Allow location for attendance</Text>
            <Text style={styles.permissionSheetText}>PeopleHRSync uses your current GPS location to securely record this attendance action.</Text>
            {!!locationPermissionRequest?.message && <Text style={styles.permissionSheetError}>{locationPermissionRequest.message}</Text>}
            {locationPermissionRequest?.canAskAgain ? (
              <TouchableOpacity style={styles.permissionPrimary} onPress={continueLocationPermission} disabled={isRequestingLocationPermission}>
                {isRequestingLocationPermission ? <ActivityIndicator color={colors.white} /> : <Text style={styles.permissionPrimaryText}>Continue</Text>}
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={styles.permissionPrimary} onPress={Linking.openSettings}><Text style={styles.permissionPrimaryText}>Open Settings</Text></TouchableOpacity>
            )}
            <TouchableOpacity style={styles.permissionSecondary} onPress={cancelLocationPermission}><Text style={styles.permissionSecondaryText}>Not now</Text></TouchableOpacity>
          </SafeAreaView>
        </View>
      </Modal>

      <Modal visible={isCheckingIn || isCheckingOut} transparent animationType="fade">
        <View style={styles.submissionOverlay}>
          <View style={styles.submissionCard} accessibilityLiveRegion="polite">
            <ActivityIndicator color={colors.primary} size="large" />
            <Text style={styles.submissionTitle}>
              {attendanceSubmissionStage === 'security'
                ? 'Verifying attendance...'
                : biometricPhase === BIOMETRIC_PHASE.LOCATION || attendanceSubmissionStage === 'location'
                ? 'Getting location...'
                : isCheckingOut ? 'Marking check-out...' : 'Marking check-in...'}
            </Text>
            <Text style={styles.submissionText}>
              {attendanceSubmissionStage === 'security'
                ? 'Confirming this device and location before face verification.'
                : biometricPhase === BIOMETRIC_PHASE.LOCATION || attendanceSubmissionStage === 'location'
                ? 'Confirming your current location for this attendance attempt.'
                : 'Securely submitting your verified attendance.'}
            </Text>
          </View>
        </View>
      </Modal>

      <Modal visible={Boolean(biometricSuccess)} transparent animationType="fade" onRequestClose={() => { setBiometricSuccess(null); setBiometricPhase(BIOMETRIC_PHASE.IDLE); }}>
        <View style={styles.successOverlay}>
          <View style={styles.successCard} accessibilityLiveRegion="polite">
            <View style={styles.successIcon}><Ionicons name="checkmark" size={34} color={colors.white} /></View>
            <Text style={styles.successTitle}>{biometricSuccess?.title}</Text>
            <Text style={styles.successText}>{biometricSuccess?.description}</Text>
            {!!biometricSuccess?.time && <Text style={styles.successTime}>{biometricSuccess.time}</Text>}
            <TouchableOpacity style={styles.successButton} onPress={() => { setBiometricSuccess(null); setBiometricPhase(BIOMETRIC_PHASE.IDLE); }}><Text style={styles.successButtonText}>{biometricSuccess?.action || 'Done'}</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>

      {renderAttendanceDetailsModal()}

      <Modal
        visible={isReasonModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (isReasonSubmissionBusy || isReasonSubmissionUnconfirmed) {
            return;
          }

          closeReasonModal();
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { width: Math.min(width - 32, 440) }]}>
            <View style={styles.modalHeaderRow}>
              <Ionicons name="location" size={24} color={colors.warning} style={styles.modalIcon} />
              <Text style={styles.modalTitle}>Location Change Detected</Text>
            </View>

            <Text style={styles.modalDescription}>
              Your checkout location is more than 500 meters away from your check-in location. Please provide a reason for this change.
            </Text>

            <AppTextInput
              style={styles.modalTextInput}
              value={locationReason}
              onChangeText={setLocationReason}
              placeholder="Enter reason for location change (minimum 10 characters)..."
              placeholderTextColor={colors.placeholder}
              multiline
              numberOfLines={4}
              maxLength={500}
              textAlignVertical="top"
              editable={!isReasonSubmissionBusy && !isReasonSubmissionUnconfirmed}
            />
            <Text style={styles.characterCountText}>
              {locationReason.length}/500 characters (min 10)
            </Text>
            {!!reasonSubmissionError && (
              <Text style={styles.reasonSubmissionError}>
                {reasonSubmissionError}
              </Text>
            )}

            <View style={styles.modalActionsRow}>
              <TouchableOpacity
                style={[
                  styles.modalCancelBtn,
                  (isReasonSubmissionBusy || isReasonSubmissionUnconfirmed) && styles.modalActionDisabled,
                ]}
                onPress={closeReasonModal}
                disabled={isReasonSubmissionBusy || isReasonSubmissionUnconfirmed}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Cancel location reason"
                accessibilityState={{ disabled: isReasonSubmissionBusy || isReasonSubmissionUnconfirmed }}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.modalSubmitBtn,
                  isReasonSubmissionBusy && styles.modalActionDisabled,
                ]}
                onPress={isReasonSubmissionUnconfirmed ? handleVerifyUnconfirmedCheckout : handleSubmitLocationReason}
                disabled={isReasonSubmissionBusy}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={isReasonSubmissionUnconfirmed ? 'Refresh checkout status' : 'Submit location reason'}
                accessibilityState={{ disabled: isReasonSubmissionBusy, busy: isReasonSubmissionBusy }}
              >
                {isReasonSubmissionBusy ? (
                  <ActivityIndicator color={colors.white} size="small" />
                ) : (
                  <Text style={styles.modalSubmitText}>
                    {isReasonSubmissionUnconfirmed ? 'Refresh Checkout Status' : 'Submit Reason'}
                  </Text>
                )}
                {isReasonSubmissionBusy && (
                  <Text style={styles.modalSubmitText}>
                    {isVerifyingReasonSubmission ? 'Verifying checkout...' : 'Submitting...'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.attendance.background,
  },
  listContent: {
    paddingTop: spacing.xxl,
    paddingBottom: 132,
  },
  heroCard: {
    backgroundColor: colors.attendance.surface,
    borderRadius: radii.compactCard,
    borderWidth: 1,
    borderColor: colors.attendance.border,
    padding: spacing.xxl,
    marginBottom: spacing.sectionGap,
    ...shadows.subtle,
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.lg,
  },
  eyebrow: {
    color: colors.textSecondary,
    fontSize: fontSizes.metricLabel,
    fontWeight: fontWeights.extraBold,
    letterSpacing: 1,
  },
  dateText: {
    color: colors.textPrimary,
    fontSize: fontSizes.title,
    fontWeight: fontWeights.extraBold,
    marginTop: spacing.xs,
  },
  currentBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    gap: spacing.xs,
  },
  currentBadgeText: {
    fontSize: fontSizes.md,
    fontWeight: fontWeights.extraBold,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.success,
  },
  heroStatusRow: {
    marginTop: spacing.xxl,
  },
  statusCopy: {
    flex: 1,
  },
  heroTitle: {
    color: colors.textPrimary,
    fontSize: 20,
    fontWeight: fontWeights.extraBold,
  },
  heroSubtitle: {
    color: colors.textSecondary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.medium,
    lineHeight: 19,
    marginTop: spacing.xs,
  },
  settingsNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
    marginTop: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.lg,
    backgroundColor: colors.warningBackground,
    borderWidth: 1,
    borderColor: colors.border,
  },
  settingsNoticeText: {
    flex: 1,
    minWidth: 0,
    color: colors.warning,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.semibold,
    lineHeight: 16,
  },
  unconfirmedNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.warning,
    backgroundColor: colors.warningBackground,
  },
  unconfirmedCopy: {
    flex: 1,
    minWidth: 0,
  },
  unconfirmedTitle: {
    color: colors.textPrimary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.extraBold,
  },
  unconfirmedText: {
    marginTop: spacing.xs,
    color: colors.textSecondary,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.medium,
    lineHeight: 16,
  },
  verifyStatusButton: {
    minHeight: sizes.minTouchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radii.lg,
    backgroundColor: colors.white,
  },
  verifyStatusText: {
    color: colors.primary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.extraBold,
  },
  metricsGrid: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.xxl,
  },
  metricTile: {
    flex: 1,
    minHeight: 78,
    backgroundColor: colors.attendance.metricBackground,
    borderRadius: radii.xxl,
    borderWidth: 1,
    borderColor: colors.attendance.border,
    padding: spacing.lg,
  },
  metricHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  metricLabel: {
    color: colors.textSecondary,
    fontSize: fontSizes.metricLabel,
    fontWeight: fontWeights.bold,
  },
  metricValue: {
    color: colors.textPrimary,
    fontSize: fontSizes.metricValue,
    fontWeight: fontWeights.extraBold,
    marginTop: spacing.md,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.xxl,
  },
  actionButton: {
    flex: 1,
    minHeight: sizes.attendanceActionHeight,
    borderRadius: radii.xl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    ...shadows.primary,
  },
  checkInButton: {
    backgroundColor: colors.attendance.checkInAction,
  },
  checkOutButton: {
    backgroundColor: colors.attendance.checkOutAction,
  },
  actionDisabled: {
    backgroundColor: colors.attendance.disabledAction,
    shadowOpacity: 0,
    elevation: 0,
  },
  actionButtonText: {
    color: colors.white,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.extraBold,
  },
  summaryCard: {
    backgroundColor: colors.attendance.surface,
    borderRadius: radii.compactCard,
    borderWidth: 1,
    borderColor: colors.attendance.border,
    padding: spacing.xxl,
    marginBottom: spacing.sectionGap,
  },
  sectionTitle: {
    color: colors.textPrimary,
    fontSize: fontSizes.button,
    fontWeight: fontWeights.extraBold,
  },
  sectionSubtitle: {
    color: colors.textSecondary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.medium,
    marginTop: spacing.xs,
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  summaryItem: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '47%',
    minWidth: 118,
    minHeight: 82,
    borderRadius: radii.xl,
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xxl,
    paddingVertical: spacing.lg,
    borderWidth: 1,
    borderColor: colors.attendance.border,
  },
  summaryItemTotal: {
    flexBasis: '100%',
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minWidth: 0,
    maxWidth: '100%',
  },
  summaryPresent: {
    backgroundColor: colors.attendance.summaryPresentBackground,
    borderColor: colors.successBackground,
  },
  summaryLate: {
    backgroundColor: colors.attendance.summaryLateBackground,
    borderColor: colors.warningBackground,
  },
  summaryLeave: {
    backgroundColor: colors.attendance.summaryLeaveBackground,
    borderColor: colors.border,
  },
  summaryAbsent: {
    backgroundColor: colors.attendance.summaryAbsentBackground,
    borderColor: colors.dangerBorder,
  },
  summaryTotal: {
    backgroundColor: colors.attendance.summaryTotalBackground,
    borderColor: colors.borderSoft,
  },
  summaryValue: {
    fontSize: fontSizes.headerTitle,
    fontWeight: fontWeights.extraBold,
    marginTop: spacing.lg,
  },
  summaryValueTotal: {
    marginTop: 0,
  },
  summaryLabel: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.extraBold,
    flexShrink: 1,
  },
  historyHeader: {
    marginTop: spacing.xs,
    marginBottom: spacing.lg,
  },
  filterPillContainer: {
    flexDirection: 'row',
    backgroundColor: colors.attendanceTabBackground,
    borderRadius: radii.pill,
    padding: spacing.xs,
    marginBottom: spacing.lg,
  },
  filterPill: {
    flex: 1,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    paddingHorizontal: spacing.xs,
  },
  activeFilterPill: {
    backgroundColor: colors.white,
    ...shadows.subtle,
  },
  filterPillText: {
    color: colors.textSecondary,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.semibold,
    textAlign: 'center',
  },
  filterPillTextSmall: {
    fontSize: fontSizes.sm,
  },
  activeFilterPillText: {
    color: colors.primary,
    fontWeight: fontWeights.extraBold,
  },
  loadingBox: {
    minHeight: 96,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    color: colors.textSecondary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.medium,
    marginTop: spacing.md,
  },
  historyErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.lg,
    marginBottom: spacing.lg,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.warningBackground,
  },
  historyErrorText: {
    flex: 1,
    minWidth: 0,
    color: colors.warning,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.semibold,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.attendance.surface,
    borderRadius: radii.xxl,
    borderWidth: 1,
    borderColor: colors.attendance.border,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  historyDate: {
    flex: 0.95,
    minWidth: 78,
  },
  historyDay: {
    color: colors.textPrimary,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.extraBold,
  },
  historySubText: {
    color: colors.placeholder,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.medium,
    marginTop: spacing.xs,
  },
  historyTimes: {
    flex: 1.1,
    gap: spacing.xs,
  },
  historyTimeText: {
    color: colors.textHeading,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.semibold,
  },
  historyTrailing: {
    flex: 1,
    alignItems: 'flex-end',
    gap: spacing.xs,
  },
  historyHours: {
    color: colors.textPrimary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.extraBold,
  },
  statusBadge: {
    maxWidth: 112,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.pill,
  },
  statusBadgeText: {
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.extraBold,
  },
  attendanceDetailsOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  attendanceDetailsCard: {
    maxHeight: '85%',
    backgroundColor: colors.white,
    borderRadius: radii.card,
    overflow: 'hidden',
    ...shadows.modal,
  },
  attendanceDetailsHeader: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingLeft: spacing.xxl,
    paddingRight: spacing.md,
    paddingVertical: spacing.md,
  },
  attendanceDetailsTitle: {
    flex: 1,
    minWidth: 0,
    color: colors.textPrimary,
    fontSize: 18,
    fontWeight: fontWeights.extraBold,
  },
  attendanceDetailsCloseButton: {
    width: sizes.minTouchTarget,
    height: sizes.minTouchTarget,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.mutedBackground,
  },
  attendanceDetailsBody: {
    padding: spacing.xxl,
    gap: spacing.lg,
  },
  attendanceDetailRow: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'flex-start',
    padding: spacing.lg,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.attendance.border,
    backgroundColor: colors.attendance.surface,
  },
  attendanceDetailIcon: {
    width: 34,
    height: 34,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.tealTintSoft,
  },
  attendanceDetailCopy: {
    flex: 1,
    minWidth: 0,
    gap: spacing.xs,
  },
  attendanceDetailLabel: {
    color: colors.textSecondary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.extraBold,
  },
  attendanceDetailValue: {
    color: colors.textPrimary,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.semibold,
    lineHeight: 21,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 36,
    paddingHorizontal: spacing.xxl,
  },
  emptyTitle: {
    color: colors.textPrimary,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.extraBold,
    marginTop: spacing.md,
  },
  emptyText: {
    color: colors.textSecondary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.medium,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.screen,
  },
  submissionOverlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.screen,
    backgroundColor: colors.overlay,
  },
  submissionCard: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.screenVertical,
    borderRadius: radii.compactCard,
    backgroundColor: colors.white,
    ...shadows.modal,
  },
  submissionTitle: {
    color: colors.textPrimary,
    fontSize: fontSizes.title,
    fontWeight: fontWeights.extraBold,
    textAlign: 'center',
  },
  submissionText: {
    color: colors.textSecondary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.medium,
    lineHeight: 19,
    textAlign: 'center',
  },
  modalCard: {
    backgroundColor: colors.white,
    borderRadius: radii.card,
    padding: spacing.screenVertical,
    ...shadows.modal,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  modalIcon: {
    marginRight: spacing.md,
  },
  modalTitle: {
    flex: 1,
    fontSize: 18,
    fontWeight: fontWeights.extraBold,
    color: colors.textPrimary,
  },
  modalDescription: {
    fontSize: 13.5,
    color: colors.textSecondary,
    lineHeight: 20,
    marginBottom: spacing.xxl,
  },
  modalTextInput: {
    backgroundColor: colors.inputBackground,
    borderRadius: radii.xl,
    borderWidth: 1.2,
    borderColor: colors.disabled,
    padding: spacing.xl,
    height: 100,
    fontSize: fontSizes.body,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  characterCountText: {
    fontSize: fontSizes.sm,
    color: colors.placeholder,
    textAlign: 'right',
    marginBottom: spacing.md,
    fontWeight: fontWeights.medium,
  },
  reasonSubmissionError: {
    color: colors.warning,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.semibold,
    lineHeight: 17,
    marginBottom: spacing.lg,
  },
  modalActionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.lg,
  },
  modalCancelBtn: {
    paddingHorizontal: spacing.xxxl,
    paddingVertical: spacing.lg,
    borderRadius: radii.lg,
    backgroundColor: colors.divider,
  },
  modalCancelText: {
    fontSize: fontSizes.body,
    fontWeight: fontWeights.bold,
    color: colors.textSecondary,
  },
  modalSubmitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: 20,
    paddingVertical: spacing.lg,
    borderRadius: radii.lg,
    backgroundColor: colors.primary,
  },
  modalActionDisabled: {
    opacity: 0.7,
  },
  modalSubmitText: {
    fontSize: fontSizes.body,
    fontWeight: fontWeights.bold,
    color: colors.white,
  },
  faceStatusNotice: { marginTop: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderWidth: 1, borderColor: colors.warning, borderRadius: radii.xl, backgroundColor: colors.warningBackground },
  faceStatusNoticeActive: { borderColor: colors.success, backgroundColor: colors.successBackground },
  faceStatusNoticeAlternative: { borderColor: colors.info, backgroundColor: colors.primaryTintSoft },
  faceStatusIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.white },
  faceStatusIconActive: { backgroundColor: colors.white },
  faceStatusCopy: { flex: 1, minWidth: 0 },
  faceStatusTitle: { color: colors.textPrimary, fontSize: fontSizes.sm, fontWeight: fontWeights.extraBold },
  faceStatusText: { marginTop: 2, color: colors.textSecondary, fontSize: fontSizes.xs, fontWeight: fontWeights.medium, lineHeight: 16 },
  faceStatusAction: { minHeight: sizes.minTouchTarget, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radii.lg, backgroundColor: colors.primary },
  faceStatusActionText: { color: colors.white, fontSize: fontSizes.sm, fontWeight: fontWeights.extraBold },
  consentOverlay: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', backgroundColor: colors.overlay },
  consentCard: { width: '100%', maxWidth: 560, maxHeight: '90%', paddingHorizontal: spacing.xxl, paddingTop: spacing.sm, paddingBottom: spacing.lg, borderTopLeftRadius: radii.card, borderTopRightRadius: radii.card, backgroundColor: colors.white, ...shadows.modal },
  sheetHandle: { alignSelf: 'center', width: 42, height: 4, marginBottom: spacing.lg, borderRadius: radii.pill, backgroundColor: colors.disabled },
  consentHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  consentIcon: { width: sizes.minTouchTarget, height: sizes.minTouchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primaryTintSoft },
  consentTitleCopy: { flex: 1, minWidth: 0 },
  consentTitle: { color: colors.textPrimary, fontSize: fontSizes.title, fontWeight: fontWeights.extraBold },
  consentSubtitle: { marginTop: spacing.xs, color: colors.textSecondary, fontSize: fontSizes.base, lineHeight: 20 },
  consentClose: { width: sizes.minTouchTarget, height: sizes.minTouchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primaryTintSoft },
  consentScroll: { marginTop: spacing.lg },
  consentScrollContent: { paddingBottom: spacing.md },
  consentSteps: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginBottom: spacing.lg },
  consentStep: { flex: 1, minHeight: sizes.minTouchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radii.lg, backgroundColor: colors.primaryTintSoft },
  stepNumber: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primary },
  stepNumberText: { color: colors.white, fontSize: fontSizes.xs, fontWeight: fontWeights.extraBold },
  stepText: { flex: 1, color: colors.textPrimary, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  privacyNotice: { gap: spacing.sm, padding: spacing.lg, borderWidth: 1, borderColor: colors.divider, borderRadius: radii.lg, backgroundColor: colors.primaryTintSoft },
  privacyNoticeTitle: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: fontWeights.extraBold },
  privacyBullet: { color: colors.textSecondary, fontSize: fontSizes.base, lineHeight: 20 },
  consentCheckboxRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingTop: spacing.sm },
  consentCheckboxText: { flex: 1, color: colors.textSecondary, fontSize: fontSizes.base, fontWeight: fontWeights.semibold, lineHeight: 20 },
  consentActions: { marginTop: spacing.xl, gap: spacing.sm },
  consentCancel: { minHeight: sizes.minTouchTarget, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl, borderRadius: radii.lg },
  consentCancelText: { color: colors.textSecondary, fontSize: fontSizes.base, fontWeight: fontWeights.bold },
  consentStart: { minHeight: sizes.buttonHeight, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg, borderRadius: radii.xl, backgroundColor: colors.primary },
  consentStartText: { color: colors.white, fontSize: fontSizes.base, fontWeight: fontWeights.extraBold },
  permissionSheet: { width: '100%', maxWidth: 560, alignItems: 'center', paddingHorizontal: spacing.xxl, paddingTop: spacing.sm, paddingBottom: spacing.xl, borderTopLeftRadius: radii.card, borderTopRightRadius: radii.card, backgroundColor: colors.white, ...shadows.modal },
  permissionSheetIcon: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md, borderRadius: radii.pill, backgroundColor: colors.primaryTintSoft },
  permissionSheetTitle: { color: colors.textPrimary, fontSize: fontSizes.title, fontWeight: fontWeights.extraBold, textAlign: 'center' },
  permissionSheetText: { marginTop: spacing.sm, color: colors.textSecondary, fontSize: fontSizes.base, lineHeight: 20, textAlign: 'center' },
  permissionSheetError: { marginTop: spacing.md, color: colors.warning, fontSize: fontSizes.sm, fontWeight: fontWeights.semibold, textAlign: 'center' },
  permissionPrimary: { width: '100%', minHeight: sizes.buttonHeight, alignItems: 'center', justifyContent: 'center', marginTop: spacing.xl, borderRadius: radii.xl, backgroundColor: colors.primary },
  permissionPrimaryText: { color: colors.white, fontSize: fontSizes.body, fontWeight: fontWeights.extraBold },
  permissionSecondary: { minHeight: sizes.minTouchTarget, alignItems: 'center', justifyContent: 'center', marginTop: spacing.sm, paddingHorizontal: spacing.xl },
  permissionSecondaryText: { color: colors.textSecondary, fontSize: fontSizes.base, fontWeight: fontWeights.bold },
  successOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.screen, backgroundColor: colors.overlay },
  successCard: { width: '100%', maxWidth: 420, alignItems: 'center', padding: spacing.screenVertical, borderRadius: radii.compactCard, backgroundColor: colors.white, ...shadows.modal },
  successIcon: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.success },
  successTitle: { marginTop: spacing.lg, color: colors.textPrimary, fontSize: fontSizes.title, fontWeight: fontWeights.extraBold, textAlign: 'center' },
  successText: { marginTop: spacing.sm, color: colors.textSecondary, fontSize: fontSizes.base, lineHeight: 20, textAlign: 'center' },
  successTime: { marginTop: spacing.md, color: colors.primary, fontSize: fontSizes.title, fontWeight: fontWeights.extraBold },
  successButton: { width: '100%', minHeight: sizes.buttonHeight, alignItems: 'center', justifyContent: 'center', marginTop: spacing.xl, borderRadius: radii.xl, backgroundColor: colors.primary },
  successButtonText: { color: colors.white, fontSize: fontSizes.body, fontWeight: fontWeights.extraBold },
});
