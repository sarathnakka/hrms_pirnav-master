import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  Linking,
  Modal,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Sharing from 'expo-sharing';
import { Ionicons } from '@expo/vector-icons';
import { usePreventRemove } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import AppTextInput from '../../shared/components/AppTextInput';
import { useAuth } from '../auth/AuthContext';
import { colors, fontSizes, fontWeights, lineHeights, radii, shadows, sizes, spacing } from '../../theme';
import {
  BANK_OPTIONS,
  BLOOD_GROUP_OPTIONS,
  DESIGNATION_OPTIONS,
  EMPTY_BANK,
  EMPTY_EDUCATION,
  EMPTY_EXPERIENCE,
  EMPTY_PERSONAL,
  EMPTY_SALARY,
  GENDER_OPTIONS,
  MARITAL_OPTIONS,
  QUALIFICATION_OPTIONS,
  STEPS,
  addDaysToDate,
  buildBankPayload,
  buildPersonalPayload,
  buildSalaryPayload,
  dateOnly,
  educationPayload,
  experiencePayload,
  formatDisplayDate,
  formatExperienceDuration,
  formatFileSize,
  formatFileSizeMB,
  maskLastFour,
  maskPan,
  hasSalaryStructure,
  isAgreementSignedStatus,
  mergeAgreementsWithLifecycle,
  normalizeAgreements,
  normalizeDocumentChecklist,
  normalizeDepartments,
  normalizeDocuments,
  normalizeEmployeeProfile,
  normalizeSalaryStructure,
  validateSalaryStructure,
} from './employeeProfileMappers';
import {
  createEmployeeSalaryStructure,
  deleteEmployeeDocument,
  downloadEmployeeDocument,
  downloadSignedAgreementDocument,
  getDepartments,
  getAgreementTemplates,
  getDocumentChecklist,
  getEmployeeDocuments,
  getEmployeeSalaryStructure,
  getMyEmployeeDetails,
  getPendingAgreements,
  getSignedAgreements,
  saveBankInfo,
  saveEducationCollection,
  saveExperienceCollection,
  savePersonalInfo,
  signEmployeeAgreement,
  updateEmployeeSalaryStructure,
  uploadEmployeeDocument,
  viewAgreementDocument,
  viewEmployeeDocument,
  viewSignedAgreementDocument,
} from './employeeProfileApi';
import { validateEmployeeDocument } from './documentOcrValidation';
import DocumentValidationWebView from './DocumentValidationWebView';

const MAX_DOCUMENT_SIZE = 500 * 1024;
const TARGET_CAPTURE_SIZE = 470 * 1024;
const MAX_SIGNATURE_SIZE = 500 * 1024;
const SUPPORTED_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'];
const CAMERA_CAPTURE_DIRECTORY = `${FileSystem.cacheDirectory || ''}employee-document-captures/`;
const CAMERA_COMPRESSION_STRATEGIES = [
  { longEdge: 1800, quality: 0.82 },
  { longEdge: 1600, quality: 0.74 },
  { longEdge: 1500, quality: 0.68 },
  { longEdge: 1400, quality: 0.62 },
  { longEdge: 1250, quality: 0.58 },
];
const DOCUMENT_LABELS = {
  '10th Certificate': '10th Certificate',
  'Intermediate / 12th Certificate': 'Intermediate / 12th Certificate',
  'Degree Certificate': 'Degree Certificate',
  'Post Graduation Certificate': 'Post-Graduation Certificate',
  'Aadhaar Card': 'Aadhaar Card',
  'PAN Card': 'PAN Card',
  'Passport Size Photo': 'Passport-size Photo',
  'Offer Letter': 'Offer Letter',
  'Appointment Letter': 'Appointment Letter',
  'Relieving Letter': 'Relieving Letter',
  'Payslip Month 1': 'Payslip - Month 1',
  'Payslip Month 2': 'Payslip - Month 2',
  'Payslip Month 3': 'Payslip - Month 3',
};
const INITIAL_DOCUMENT_VALIDATION = {
  status: 'idle',
  title: '',
  message: '',
  fileKey: '',
  documentType: '',
};

function normalizeDocumentType(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function getFriendlyDocumentLabel(value) {
  return DOCUMENT_LABELS[value] || value || 'Document';
}

function getDocumentStatusTone(status, uploaded) {
  const normalized = String(status || '').trim().toLowerCase();
  if (normalized.includes('reject')) return 'error';
  if (normalized.includes('verify') || normalized.includes('approved')) return 'success';
  if (uploaded) return 'warning';
  return 'neutral';
}

function getDocumentStatusText(status, uploaded) {
  if (!uploaded) return 'Not uploaded';
  return String(status || '').trim() || 'Pending';
}

function getFileExtension(file = {}) {
  const name = String(file.name || file.fileName || '').trim();
  const match = /\.([A-Za-z0-9]+)$/.exec(name);
  return match ? match[1].toLowerCase() : '';
}

function isSupportedDocumentFile(file = {}) {
  const extension = getFileExtension(file);
  const mimeType = String(file.mimeType || file.type || '').toLowerCase();
  return (
    SUPPORTED_FILE_TYPES.includes(mimeType) ||
    ['pdf', 'jpg', 'jpeg', 'png'].includes(extension)
  );
}

function isImageDocumentFile(file = {}) {
  const extension = getFileExtension(file);
  const mimeType = String(file.mimeType || file.type || '').toLowerCase();
  return mimeType.startsWith('image/') || ['jpg', 'jpeg', 'png'].includes(extension);
}

function sanitizeCaptureFilePart(value, fallback = 'document-capture') {
  const normalized = String(value || '')
    .replace(/[/\\?%*:|"<>]/g, '-')
    .replace(/[^A-Za-z0-9._ -]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .trim();
  return normalized || fallback;
}

function getCaptureTimestamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

function getDocumentCaptureFilename(documentTypeValue) {
  return `${sanitizeCaptureFilePart(getFriendlyDocumentLabel(documentTypeValue))}-${getCaptureTimestamp()}.jpg`;
}

function getDocumentValidationType(value) {
  const normalized = String(value || '').trim();
  if (normalized === 'Post-Graduation Certificate') return 'Post Graduation Certificate';
  if (normalized === 'Passport-size Photo') return 'Passport Size Photo';
  if (normalized === 'Payslip - Month 1') return 'Payslip Month 1';
  if (normalized === 'Payslip - Month 2') return 'Payslip Month 2';
  if (normalized === 'Payslip - Month 3') return 'Payslip Month 3';
  return normalized;
}

function getDocumentFileKey(file = {}) {
  if (!file) return '';
  return [
    file.uri || '',
    file.name || file.fileName || '',
    file.size || '',
    file.mimeType || file.type || '',
  ].join('|');
}

function getResizeAction(asset = {}, longEdge) {
  const width = Number(asset.width);
  const height = Number(asset.height);

  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { resize: { width: longEdge } };
  }

  if (Math.max(width, height) <= longEdge) {
    return null;
  }

  return width >= height
    ? { resize: { width: longEdge } }
    : { resize: { height: longEdge } };
}

async function ensureCameraCaptureDirectory() {
  if (!CAMERA_CAPTURE_DIRECTORY) {
    throw new Error('A writable image cache is unavailable.');
  }

  await FileSystem.makeDirectoryAsync(CAMERA_CAPTURE_DIRECTORY, { intermediates: true });
}

async function getLocalFileSize(uri) {
  const info = await FileSystem.getInfoAsync(uri);
  return info.exists ? Number(info.size || 0) : 0;
}

async function safeDeleteCameraFile(fileOrUri) {
  const uri = typeof fileOrUri === 'string' ? fileOrUri : fileOrUri?.uri;
  const isAppCapture =
    uri &&
    CAMERA_CAPTURE_DIRECTORY &&
    uri.startsWith(CAMERA_CAPTURE_DIRECTORY);

  if (!isAppCapture) return;

  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch {
    // Best-effort cleanup only; never block the employee flow.
  }
}

async function compressCapturedDocument(asset, documentTypeValue, filename = getDocumentCaptureFilename(documentTypeValue)) {
  if (!asset?.uri) {
    throw new Error('The captured image was not returned by the camera.');
  }

  await ensureCameraCaptureDirectory();

  const finalUri = `${CAMERA_CAPTURE_DIRECTORY}${filename}`;
  await FileSystem.deleteAsync(finalUri, { idempotent: true });

  let smallestCandidate = null;

  for (const strategy of CAMERA_COMPRESSION_STRATEGIES) {
    const resizeAction = getResizeAction(asset, strategy.longEdge);
    const actions = resizeAction ? [resizeAction] : [];
    const processed = await ImageManipulator.manipulateAsync(asset.uri, actions, {
      compress: strategy.quality,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    const size = await getLocalFileSize(processed.uri);

    if (size <= TARGET_CAPTURE_SIZE) {
      await FileSystem.copyAsync({ from: processed.uri, to: finalUri });
      await FileSystem.deleteAsync(processed.uri, { idempotent: true });
      if (smallestCandidate?.uri) {
        await FileSystem.deleteAsync(smallestCandidate.uri, { idempotent: true });
      }
      const finalSize = await getLocalFileSize(finalUri);

      if (finalSize <= MAX_DOCUMENT_SIZE) {
        return {
          uri: finalUri,
          name: filename,
          mimeType: 'image/jpeg',
          type: 'image/jpeg',
          size: finalSize,
          source: 'camera',
          appOwned: true,
        };
      }
    }

    if (!smallestCandidate || size < smallestCandidate.size) {
      if (smallestCandidate?.uri) {
        await FileSystem.deleteAsync(smallestCandidate.uri, { idempotent: true });
      }
      smallestCandidate = { uri: processed.uri, size };
    } else {
      await FileSystem.deleteAsync(processed.uri, { idempotent: true });
    }
  }

  if (smallestCandidate?.uri && smallestCandidate.size <= MAX_DOCUMENT_SIZE) {
    await FileSystem.copyAsync({ from: smallestCandidate.uri, to: finalUri });
    await FileSystem.deleteAsync(smallestCandidate.uri, { idempotent: true });
    const finalSize = await getLocalFileSize(finalUri);

    if (finalSize <= MAX_DOCUMENT_SIZE) {
      return {
        uri: finalUri,
        name: filename,
        mimeType: 'image/jpeg',
        type: 'image/jpeg',
        size: finalSize,
        source: 'camera',
        appOwned: true,
      };
    }
  }

  if (smallestCandidate?.uri) {
    await FileSystem.deleteAsync(smallestCandidate.uri, { idempotent: true });
  }
  await FileSystem.deleteAsync(finalUri, { idempotent: true });

  throw new Error('The captured image could not be reduced below the 500 KB document limit while keeping it readable. Please retake the photo from a little farther away or upload an existing compressed image.');
}

function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function valueText(value) {
  if (value === null || value === undefined || value === '') return '-';
  return String(value);
}

function agreementText(value, fallback = '-') {
  const normalized = String(value ?? '').trim();
  return normalized || fallback;
}

function getAgreementDisplayId(agreement = {}) {
  return (
    agreement.agreementId ||
    agreement.employeeAgreementId ||
    agreement.pendingEmployeeAgreementId ||
    agreement.signedEmployeeAgreementId ||
    agreement.documentId ||
    agreement.agreementCode ||
    agreement.id ||
    ''
  );
}

function getAgreementFileName(agreement = {}, signed = false) {
  const base = String(agreement.agreementName || agreement.agreementCode || 'Agreement')
    .replace(/[/\\?%*:|"<>]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  return `${signed ? 'Signed-' : ''}${base || 'Agreement'}.pdf`;
}

function isAgreementSigned(agreement = {}) {
  return Boolean(agreement?.signedEmployeeAgreementId || isAgreementSignedStatus(agreement?.status));
}

function firstError(errors) {
  return Object.values(errors).find(Boolean) || 'Please review the highlighted fields.';
}

function isDuplicateSalaryRecordError(error) {
  if (error?.status !== 400) return false;
  const message = String(
    error?.data?.message ||
    error?.data?.error ||
    error?.data?.title ||
    error?.data ||
    error?.message ||
    ''
  ).toLowerCase();
  return message.includes('already');
}

const STEP_LABELS = ['Personal', 'Bank', 'Education', 'Experience', 'Documents', 'Review'];

function Stepper({ step, maxStep, onStepPress, completedStepIndexes = [], showCompletion = false }) {
  const scrollRef = useRef(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      x: Math.max(0, step * 94 - 24),
      animated: true,
    });
  }, [step]);

  return (
    <View style={styles.stepperCard}>
      <View style={styles.stepperTop}>
        <Text style={styles.stepTitle}>{STEPS[step]}</Text>
        <Text style={styles.stepCount}>Step {step + 1} of {STEPS.length}</Text>
      </View>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.numberStepper}
      >
        {STEP_LABELS.map((label, index) => {
          const isCurrent = index === step;
          const unlocked = index <= maxStep;
          const isCompleted = Boolean(showCompletion && !isCurrent && completedStepIndexes.includes(index));
          const isConnectorCompleted = Boolean(showCompletion && completedStepIndexes.includes(index));
          const accessibilityStateLabel = isCurrent
            ? 'current'
            : isCompleted
              ? 'completed'
              : unlocked
                ? 'available'
                : 'locked';

          return (
            <View key={label} style={styles.stepItemWrap}>
              <TouchableOpacity
                style={[
                  styles.stepItem,
                  isCurrent && styles.stepItemCurrent,
                  !unlocked && styles.stepItemLocked,
                ]}
                disabled={!unlocked}
                onPress={() => onStepPress(index)}
                activeOpacity={0.82}
                accessibilityRole="button"
                accessibilityState={{ disabled: !unlocked, selected: isCurrent }}
                accessibilityLabel={`${label}, step ${index + 1} of ${STEPS.length}, ${accessibilityStateLabel}`}
              >
                <View style={[
                  styles.stepCircle,
                  isCompleted && styles.stepCircleDone,
                  isCurrent && styles.stepCircleCurrent,
                ]}>
                  {isCompleted ? (
                    <Ionicons name="checkmark" size={14} color={colors.white} />
                  ) : (
                    <Text style={[styles.stepCircleText, isCurrent && styles.stepCircleTextCurrent]}>
                      {index + 1}
                    </Text>
                  )}
                </View>
                <Text style={[styles.stepLabel, isCurrent && styles.stepLabelCurrent]} numberOfLines={1}>
                  {label}
                </Text>
              </TouchableOpacity>
              {index < STEP_LABELS.length - 1 && (
                <View style={[styles.stepConnector, isConnectorCompleted && styles.stepConnectorDone]} />
              )}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

function Field({
  label,
  value,
  onChangeText,
  error,
  keyboardType,
  secureTextEntry,
  editable = true,
  multiline = false,
  autoCapitalize = 'sentences',
  maxLength,
  placeholder,
  onFocus,
  onBlur,
}) {
  const inputRef = useRef(null);

  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.label}>{label}</Text>
      <AppTextInput
        ref={inputRef}
        style={[styles.input, multiline && styles.multilineInput, error && styles.inputError, !editable && styles.inputDisabled]}
        value={value}
        onChangeText={onChangeText}
        editable={editable}
        multiline={multiline}
        keyboardType={keyboardType}
        secureTextEntry={secureTextEntry}
        autoCapitalize={autoCapitalize}
        maxLength={maxLength}
        placeholder={placeholder}
        onFocus={(event) => onFocus?.(event, inputRef.current)}
        onBlur={(event) => onBlur?.(event, inputRef.current)}
        placeholderTextColor={colors.placeholder}
        accessibilityLabel={label}
      />
      {!!error && <Text style={styles.errorText}>{error}</Text>}
    </View>
  );
}

function OptionField({ label, value, options, onChange, error, disabled = false }) {
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.optionsBox, error && styles.inputError, disabled && styles.readOnlyControl]}>
        {options.map((option) => {
          const selected = value === option;
          return (
            <TouchableOpacity
              key={option}
              style={[styles.optionChip, selected && styles.optionChipActive, disabled && styles.optionChipDisabled]}
              onPress={() => onChange(option)}
              disabled={disabled}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled }}
              accessibilityLabel={`${label}: ${option}`}
            >
              <Text style={[styles.optionText, selected && styles.optionTextActive, disabled && styles.readOnlyValue]}>{option}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {!!error && <Text style={styles.errorText}>{error}</Text>}
    </View>
  );
}

function normalizeSelectionOptions(options) {
  return options.map((option) => {
    if (typeof option === 'string') {
      return { label: option, value: option };
    }
    return {
      label: option.label || option.name || String(option.value || ''),
      value: option.value ?? option.id ?? option.label,
      group: option.group,
      helper: option.helper,
      disabled: option.disabled,
    };
  }).filter((option) => option.label && option.value !== undefined && option.value !== null);
}

function SelectionField({ label, value, options, onChange, error, placeholder = 'Select', searchable = true, disabled = false }) {
  const [visible, setVisible] = useState(false);
  const [query, setQuery] = useState('');
  const closeSelector = () => {
    Keyboard.dismiss();
    setVisible(false);
    setQuery('');
  };
  const normalizedOptions = useMemo(() => normalizeSelectionOptions(options), [options]);
  const selected = normalizedOptions.find((option) => String(option.value) === String(value));
  const filteredOptions = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return normalizedOptions;
    return normalizedOptions.filter((option) =>
      `${option.label} ${option.group || ''} ${option.helper || ''}`.toLowerCase().includes(needle)
    );
  }, [normalizedOptions, query]);
  let currentGroup = '';

  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.label}>{label}</Text>
      <TouchableOpacity
        style={[styles.selectField, error && styles.inputError, disabled && styles.inputDisabled]}
        onPress={() => setVisible(true)}
        disabled={disabled}
        activeOpacity={0.82}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        accessibilityLabel={`${label}. ${selected?.label || placeholder}`}
      >
        <Text style={[styles.selectFieldText, disabled && selected && String(selected.value) !== '' && styles.readOnlyValue, (!selected || String(selected.value) === '') && styles.placeholderText]} numberOfLines={1}>
          {selected?.label || placeholder}
        </Text>
        <Ionicons name="chevron-down" size={18} color={colors.primary} />
      </TouchableOpacity>
      {!!error && <Text style={styles.errorText}>{error}</Text>}

      <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={closeSelector}>
        <KeyboardAvoidingView
          style={styles.modalKeyboardAvoider}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalOverlay}>
          <View style={styles.selectorModal}>
            <View style={styles.selectorHeader}>
              <View>
                <Text style={styles.selectorTitle}>{label}</Text>
                <Text style={styles.selectorSubtitle}>Choose one option</Text>
              </View>
              <TouchableOpacity style={styles.modalClose} onPress={closeSelector} accessibilityRole="button" accessibilityLabel="Close selector">
                <Ionicons name="close" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            {searchable && (
              <View style={styles.selectorSearch}>
                <Ionicons name="search-outline" size={18} color={colors.textSecondary} />
                <AppTextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder={`Search ${label.toLowerCase()}`}
                  placeholderTextColor={colors.placeholder}
                  style={styles.selectorSearchInput}
                  autoCapitalize="none"
                />
              </View>
            )}
            <ScrollView
              style={styles.selectorList}
              contentContainerStyle={styles.selectorListContent}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'none'}
            >
              {filteredOptions.map((option) => {
                const checked = String(option.value) === String(value);
                const showGroup = option.group && option.group !== currentGroup;
                if (showGroup) currentGroup = option.group;

                return (
                  <View key={`${option.group || 'option'}-${option.value}`}>
                    {showGroup && <Text style={styles.selectorGroup}>{option.group}</Text>}
                    <TouchableOpacity
                      style={[styles.selectorRow, checked && styles.selectorRowActive, option.disabled && styles.selectorRowDisabled]}
                      onPress={() => {
                        if (option.disabled) {
                          return;
                        }
                        onChange(option.value);
                        closeSelector();
                      }}
                      disabled={option.disabled}
                      activeOpacity={0.82}
                      accessibilityRole="button"
                      accessibilityState={{ selected: checked, disabled: option.disabled }}
                    >
                      <View style={styles.selectorTextWrap}>
                        <Text style={[styles.selectorRowText, checked && styles.selectorRowTextActive]}>{option.label}</Text>
                        {!!option.helper && <Text style={styles.selectorRowHelper}>{option.helper}</Text>}
                      </View>
                      {checked && <Ionicons name="checkmark-circle" size={20} color={colors.primary} />}
                    </TouchableOpacity>
                  </View>
                );
              })}
              {!filteredOptions.length && <Text style={styles.emptyText}>No options found.</Text>}
            </ScrollView>
          </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

function getPickerDate(value, minimumDate, maximumDate) {
  const normalized = dateOnly(value);
  let candidate = normalized ? new Date(`${normalized}T00:00:00`) : new Date();
  if (minimumDate && candidate < minimumDate) {
    candidate = new Date(minimumDate.getTime());
  }
  if (maximumDate && candidate > maximumDate) {
    candidate = new Date(maximumDate.getTime());
  }
  return candidate;
}

function DateField({ label, value, onChange, error, disabled = false, minimumDate, maximumDate }) {
  const [showPicker, setShowPicker] = useState(false);
  const [iosDate, setIosDate] = useState(() => getPickerDate(value, minimumDate, maximumDate));

  const openPicker = () => {
    Keyboard.dismiss();
    setIosDate(getPickerDate(value, minimumDate, maximumDate));
    setShowPicker(true);
  };

  const confirmIosDate = () => {
    const clamped = getPickerDate(dateOnly(iosDate), minimumDate, maximumDate);
    onChange(dateOnly(clamped));
    setShowPicker(false);
  };

  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.label}>{label}</Text>
      <TouchableOpacity
        style={[styles.input, styles.dateInput, error && styles.inputError, disabled && styles.inputDisabled]}
        onPress={openPicker}
        disabled={disabled}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        accessibilityLabel={label}
      >
        <Text style={[styles.dateText, disabled && value && styles.readOnlyValue, !value && styles.placeholderText]}>
          {value ? formatDisplayDate(value) : 'Select date'}
        </Text>
        <Ionicons name="calendar-outline" size={20} color={colors.primary} />
      </TouchableOpacity>
      {Platform.OS === 'ios' ? (
        <Modal
          visible={showPicker}
          transparent
          animationType="fade"
          statusBarTranslucent
          onRequestClose={() => setShowPicker(false)}
        >
          <View style={styles.dateModalOverlay}>
            <TouchableOpacity
              style={StyleSheet.absoluteFill}
              activeOpacity={1}
              onPress={() => setShowPicker(false)}
              accessibilityRole="button"
              accessibilityLabel={`Close ${label} picker`}
            />
            <View style={styles.datePickerCard}>
              <View style={styles.datePickerHeader}>
                <View style={styles.datePickerTitleRow}>
                  <View style={styles.datePickerIconBadge}>
                    <Ionicons name="calendar-outline" size={18} color={colors.primary} />
                  </View>
                  <View style={styles.datePickerTitleWrap}>
                    <Text style={styles.datePickerTitle}>{label}</Text>
                    <Text style={styles.datePickerSubtitle}>{formatDisplayDate(dateOnly(iosDate))}</Text>
                  </View>
                </View>
                <TouchableOpacity
                  style={styles.modalClose}
                  onPress={() => setShowPicker(false)}
                  accessibilityRole="button"
                  accessibilityLabel={`Close ${label} picker`}
                >
                  <Ionicons name="close" size={20} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
              <View style={styles.datePickerWheelWrap}>
                <DateTimePicker
                  value={iosDate}
                  mode="date"
                  display="spinner"
                  minimumDate={minimumDate}
                  maximumDate={maximumDate}
                  style={styles.datePickerWheel}
                  onChange={(event, selectedDate) => {
                    if (event?.type === 'dismissed') return;
                    if (selectedDate) {
                      setIosDate(selectedDate);
                    }
                  }}
                />
              </View>
              <View style={styles.datePickerActions}>
                <TouchableOpacity
                  style={styles.datePickerCancelButton}
                  onPress={() => setShowPicker(false)}
                  activeOpacity={0.78}
                  accessibilityRole="button"
                  accessibilityLabel={`Cancel ${label}`}
                >
                  <Text style={styles.datePickerCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.datePickerDoneButton}
                  onPress={confirmIosDate}
                  activeOpacity={0.84}
                  accessibilityRole="button"
                  accessibilityLabel={`Done selecting ${label}`}
                >
                  <Text style={styles.datePickerDoneText}>Done</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      ) : (
        showPicker && (
          <DateTimePicker
            value={getPickerDate(value, minimumDate, maximumDate)}
            mode="date"
            display="default"
            minimumDate={minimumDate}
            maximumDate={maximumDate}
            onChange={(event, selectedDate) => {
              setShowPicker(false);
              if (event?.type === 'dismissed') return;
              if (selectedDate) {
                const clamped = getPickerDate(dateOnly(selectedDate), minimumDate, maximumDate);
                onChange(dateOnly(clamped));
              }
            }}
          />
        )
      )}
      {!!error && <Text style={styles.errorText}>{error}</Text>}
    </View>
  );
}

function Section({ title, children }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function ActionRow({ step, loading, disabled = false, onBack, onSkip, onNext, nextLabel = 'Update & Next' }) {
  const isDisabled = loading || disabled;

  return (
    <View style={styles.actions}>
      {(step > 0 || onSkip) && (
        <View style={styles.secondaryActionRow}>
          {step > 0 && (
            <TouchableOpacity
              style={[styles.secondaryButton, isDisabled && styles.secondaryButtonDisabled]}
              onPress={onBack}
              disabled={isDisabled}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ disabled: isDisabled }}
            >
              <Ionicons name="arrow-back" size={16} color={colors.primary} />
              <Text style={styles.secondaryButtonText}>Back</Text>
            </TouchableOpacity>
          )}
          {onSkip && (
            <TouchableOpacity
              style={[styles.secondaryButton, isDisabled && styles.secondaryButtonDisabled]}
              onPress={onSkip}
              disabled={isDisabled}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ disabled: isDisabled }}
            >
              <Text style={styles.secondaryButtonText}>Skip</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
      <TouchableOpacity
        style={[styles.primaryButton, isDisabled && styles.buttonDisabled]}
        onPress={onNext}
        disabled={isDisabled}
        activeOpacity={0.82}
        accessibilityRole="button"
        accessibilityState={{ disabled: isDisabled }}
      >
        {loading ? (
          <ActivityIndicator color={colors.white} />
        ) : (
          <>
            <Text style={styles.primaryButtonText}>{nextLabel}</Text>
            <Ionicons name={nextLabel === 'Finish' ? 'checkmark-circle-outline' : 'arrow-forward'} size={18} color={colors.white} />
          </>
        )}
      </TouchableOpacity>
    </View>
  );
}

function ViewNavigationRow({ step, onBack, onNext }) {
  const canGoBack = step > 0;
  const canGoNext = step < STEPS.length - 1;

  if (!canGoBack && !canGoNext) return null;

  return (
    <View style={styles.actions}>
      <View style={styles.secondaryActionRow}>
        {canGoBack && (
          <TouchableOpacity style={styles.secondaryButton} onPress={onBack} activeOpacity={0.8} accessibilityRole="button">
            <Ionicons name="arrow-back" size={16} color={colors.primary} />
            <Text style={styles.secondaryButtonText}>Previous</Text>
          </TouchableOpacity>
        )}
        {canGoNext && (
          <TouchableOpacity style={styles.secondaryButton} onPress={onNext} activeOpacity={0.8} accessibilityRole="button">
            <Text style={styles.secondaryButtonText}>Next</Text>
            <Ionicons name="arrow-forward" size={16} color={colors.primary} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

export default function EditEmployeeScreen({ navigation }) {
  const { token, refreshUserIdentity } = useAuth();
  const insets = useSafeAreaInsets();
  const abortRef = useRef(null);
  const scrollRef = useRef(null);
  const [step, setStep] = useState(0);
  const [maxStep, setMaxStep] = useState(0);
  const [profile, setProfile] = useState(null);
  const [employeeId, setEmployeeId] = useState('');
  const [departments, setDepartments] = useState([]);
  const [personal, setPersonal] = useState(EMPTY_PERSONAL);
  const [bank, setBank] = useState(EMPTY_BANK);
  const [salary, setSalary] = useState(EMPTY_SALARY);
  const [salaryStatus, setSalaryStatus] = useState('idle');
  const [salaryError, setSalaryError] = useState('');
  const [education, setEducation] = useState([EMPTY_EDUCATION]);
  const [experience, setExperience] = useState([EMPTY_EXPERIENCE]);
  const [documents, setDocuments] = useState([]);
  const [documentChecklist, setDocumentChecklist] = useState([]);
  const [agreements, setAgreements] = useState([]);
  const [agreementTemplates, setAgreementTemplates] = useState([]);
  const [pendingAgreements, setPendingAgreements] = useState([]);
  const [signedAgreements, setSignedAgreements] = useState([]);
  const [selectedAgreement, setSelectedAgreement] = useState(null);
  const [pendingAgreementCount, setPendingAgreementCount] = useState(0);
  const [signedAgreementCount, setSignedAgreementCount] = useState(0);
  const [documentType, setDocumentType] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [agreementForm, setAgreementForm] = useState({ agreementId: '', signatureName: '', signedLocation: '', signatureFile: null });
  const [activeDocumentTab, setActiveDocumentTab] = useState('documents');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isUploadingDocument, setIsUploadingDocument] = useState(false);
  const [isSavingDocumentsStep, setIsSavingDocumentsStep] = useState(false);
  const [isLoadingDocuments, setIsLoadingDocuments] = useState(false);
  const [isLoadingChecklist, setIsLoadingChecklist] = useState(false);
  const [agreementLoading, setAgreementLoading] = useState(false);
  const [agreementError, setAgreementError] = useState('');
  const [documentError, setDocumentError] = useState('');
  const [documentValidation, setDocumentValidation] = useState(INITIAL_DOCUMENT_VALIDATION);
  const [isValidationMessageDismissed, setIsValidationMessageDismissed] = useState(false);
  const [isValidatingDocument, setIsValidatingDocument] = useState(false);
  const [checklistError, setChecklistError] = useState('');
  const [fileAction, setFileAction] = useState('');
  const [documentPreview, setDocumentPreview] = useState(null);
  const [capturePreviewFile, setCapturePreviewFile] = useState(null);
  const [signatureCapturePreview, setSignatureCapturePreview] = useState(null);
  const [isPreparingSignature, setIsPreparingSignature] = useState(false);
  const [isCapturingDocument, setIsCapturingDocument] = useState(false);
  const [isPreparingCapture, setIsPreparingCapture] = useState(false);
  const [errors, setErrors] = useState({});
  const [apiError, setApiError] = useState('');
  const [success, setSuccess] = useState('');
  const [finishSuccessVisible, setFinishSuccessVisible] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [completedStepIndexes, setCompletedStepIndexes] = useState([]);
  const uploadLockRef = useRef(false);
  const validationLockRef = useRef(false);
  const validationRequestRef = useRef(0);
  const documentValidatorRef = useRef(null);
  const cameraActionLockRef = useRef(false);
  const signatureCameraLockRef = useRef(false);
  const agreementActionLockRef = useRef(false);
  const agreementSubmissionLockRef = useRef(false);
  const selectedFileRef = useRef(null);
  const capturePreviewRef = useRef(null);
  const documentPreviewUriRef = useRef('');
  const mountedRef = useRef(true);
  const focusedInputRef = useRef(null);
  const focusRequestRef = useRef(0);
  const revealFrameRef = useRef(null);
  const keyboardTopRef = useRef(null);
  const lastRevealSignatureRef = useRef('');
  const scrollOffsetRef = useRef(0);
  const salaryLoadVersionRef = useRef(0);
  const salaryDirtyRef = useRef(false);
  const financialSaveLockRef = useRef(false);

  const documentTypeOptions = useMemo(() => {
    return [
      {
        label: 'Select',
        value: '',
        helper: 'Choose a document type to upload',
      },
      ...documentChecklist.map((item) => ({
        label: `${getFriendlyDocumentLabel(item.documentType)}${item.uploaded ? ' - Uploaded' : ''}`,
        value: item.documentType,
        helper: item.uploaded
          ? `Status: ${getDocumentStatusText(item.status, item.uploaded)}`
          : 'Upload required',
        disabled: item.uploaded,
      })),
    ];
  }, [documentChecklist]);
  const uploadedDocumentCount = useMemo(
    () => documentChecklist.filter((item) => item.uploaded).length,
    [documentChecklist]
  );
  const totalDocumentCount = documentChecklist.length;
  const remainingDocumentCount = Math.max(totalDocumentCount - uploadedDocumentCount, 0);
  const documentProgress = totalDocumentCount ? uploadedDocumentCount / totalDocumentCount : 0;
  const agreementOptions = useMemo(
    () => agreements.map((item) => ({
      label: item.agreementName || item.agreementType || `Agreement ${item.id}`,
      value: item.agreementId || item.id,
      helper: item.status,
    })),
    [agreements]
  );
  const selectedFileKey = useMemo(() => getDocumentFileKey(selectedFile), [selectedFile]);
  const validationDocumentType = useMemo(() => getDocumentValidationType(documentType), [documentType]);
  const hasValidDocumentValidation =
    Boolean(selectedFile && documentType) &&
    documentValidation.status === 'valid' &&
    documentValidation.fileKey === selectedFileKey &&
    documentValidation.documentType === validationDocumentType;
  const salaryReady = salaryStatus === 'existing' || salaryStatus === 'missing';
  const salaryFieldErrors = errors.salary || {};
  const markStepCompleted = useCallback((stepIndex) => {
    setCompletedStepIndexes((current) => (
      current.includes(stepIndex) ? current : [...current, stepIndex]
    ));
  }, []);

  const clearCompletedSteps = useCallback(() => {
    setCompletedStepIndexes([]);
  }, []);

  const cancelScheduledReveal = useCallback(() => {
    if (revealFrameRef.current !== null) {
      cancelAnimationFrame(revealFrameRef.current);
      revealFrameRef.current = null;
    }
  }, []);

  const measureAndRevealInput = useCallback((requestId, keyboardTop) => {
    const focusedInput = focusedInputRef.current;
    const scroller = scrollRef.current;
    if (!focusedInput?.measureInWindow || !scroller || requestId !== focusRequestRef.current) return;

    scroller.measureInWindow((scrollX, scrollY, scrollWidth, scrollHeight) => {
      if (requestId !== focusRequestRef.current || focusedInputRef.current !== focusedInput) return;
      focusedInput.measureInWindow((inputX, inputY, inputWidth, inputHeight) => {
        if (requestId !== focusRequestRef.current || focusedInputRef.current !== focusedInput) return;

        const margin = spacing.lg;
        const viewportTop = scrollY + margin;
        const resizedViewportBottom = scrollY + scrollHeight;
        const viewportBottom = Math.min(
          resizedViewportBottom,
          Number.isFinite(keyboardTop) ? keyboardTop : resizedViewportBottom
        ) - margin;
        const inputBottom = inputY + inputHeight;
        let delta = 0;

        if (inputY < viewportTop) delta = inputY - viewportTop;
        else if (inputBottom > viewportBottom) delta = inputBottom - viewportBottom;

        if (Math.abs(delta) < 2) return;
        const targetOffset = Math.max(0, scrollOffsetRef.current + delta);
        scrollOffsetRef.current = targetOffset;
        scroller.scrollTo({ y: targetOffset, animated: true });
      });
    });
  }, []);

  const scheduleFocusedInputReveal = useCallback((requestId, keyboardTop) => {
    if (!Number.isFinite(keyboardTop) || requestId !== focusRequestRef.current) return;
    const signature = `${requestId}:${Math.round(keyboardTop)}`;
    if (lastRevealSignatureRef.current === signature) return;

    lastRevealSignatureRef.current = signature;
    cancelScheduledReveal();
    revealFrameRef.current = requestAnimationFrame(() => {
      revealFrameRef.current = null;
      measureAndRevealInput(requestId, keyboardTop);
    });
  }, [cancelScheduledReveal, measureAndRevealInput]);

  const handleInputFocus = useCallback((event, input) => {
    if (!input?.measureInWindow) return;
    const requestId = focusRequestRef.current + 1;
    focusRequestRef.current = requestId;
    focusedInputRef.current = input;
    lastRevealSignatureRef.current = '';

    const metrics = typeof Keyboard.metrics === 'function' ? Keyboard.metrics() : null;
    const keyboardTop = metrics?.screenY ?? keyboardTopRef.current;
    if (typeof Keyboard.isVisible === 'function' && Keyboard.isVisible() && Number.isFinite(keyboardTop)) {
      keyboardTopRef.current = keyboardTop;
      scheduleFocusedInputReveal(requestId, keyboardTop);
    }
  }, [scheduleFocusedInputReveal]);

  const handleInputBlur = useCallback((event, input) => {
    if (focusedInputRef.current === input) {
      focusRequestRef.current += 1;
      focusedInputRef.current = null;
      lastRevealSignatureRef.current = '';
      cancelScheduledReveal();
    }
  }, [cancelScheduledReveal]);

  useEffect(() => {
    const showSubscription = Keyboard.addListener('keyboardDidShow', (event) => {
      const keyboardTop = event?.endCoordinates?.screenY;
      if (!Number.isFinite(keyboardTop) || !focusedInputRef.current) return;
      keyboardTopRef.current = keyboardTop;
      scheduleFocusedInputReveal(focusRequestRef.current, keyboardTop);
    });
    const hideSubscription = Keyboard.addListener('keyboardDidHide', () => {
      keyboardTopRef.current = null;
      lastRevealSignatureRef.current = '';
      cancelScheduledReveal();
    });
    return () => {
      showSubscription.remove();
      hideSubscription.remove();
      cancelScheduledReveal();
    };
  }, [cancelScheduledReveal, scheduleFocusedInputReveal]);

  useEffect(() => {
    focusRequestRef.current += 1;
    focusedInputRef.current = null;
    lastRevealSignatureRef.current = '';
    cancelScheduledReveal();
    Keyboard.dismiss();
    scrollRef.current?.scrollTo({ y: 0, animated: true });
    scrollOffsetRef.current = 0;
  }, [cancelScheduledReveal, step]);

  useEffect(() => {
    selectedFileRef.current = selectedFile;
  }, [selectedFile]);

  useEffect(() => {
    capturePreviewRef.current = capturePreviewFile;
  }, [capturePreviewFile]);

  useEffect(() => {
    documentPreviewUriRef.current = documentPreview?.file?.uri || '';
  }, [documentPreview]);

  useEffect(() => () => {
    safeDeleteCameraFile(agreementForm.signatureFile);
  }, [agreementForm.signatureFile]);

  useEffect(() => () => {
    mountedRef.current = false;
    safeDeleteCameraFile(selectedFileRef.current);
    safeDeleteCameraFile(capturePreviewRef.current);
    if (documentPreviewUriRef.current) {
      FileSystem.deleteAsync(documentPreviewUriRef.current, { idempotent: true }).catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!success) return undefined;
    const timer = setTimeout(() => setSuccess(''), 2600);
    return () => clearTimeout(timer);
  }, [success]);

  useEffect(() => {
    if (documentValidation.status !== 'valid' || isValidationMessageDismissed) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setIsValidationMessageDismissed(true);
    }, 3000);
    return () => clearTimeout(timer);
  }, [documentValidation, isValidationMessageDismissed]);

  usePreventRemove(isEditMode && dirty, ({ data }) => {
    Alert.alert('Discard unsaved changes?', 'Your current step has unsaved changes.', [
      { text: 'Keep Editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          setDirty(false);
          navigation.dispatch(data.action);
        },
      },
    ]);
  });

  const replaceSelectedDocumentFile = useCallback((nextFile) => {
    validationRequestRef.current += 1;
    validationLockRef.current = false;
    setIsValidatingDocument(false);
    setDocumentValidation(INITIAL_DOCUMENT_VALIDATION);
    setIsValidationMessageDismissed(false);
    const previousFile = selectedFileRef.current;
    if ((previousFile?.source === 'camera' || previousFile?.appOwned) && previousFile.uri !== nextFile?.uri) {
      safeDeleteCameraFile(previousFile);
    }

    selectedFileRef.current = nextFile;
    setSelectedFile(nextFile);
  }, []);

  const replaceCapturePreviewFile = useCallback((nextFile) => {
    const previousFile = capturePreviewRef.current;
    if (previousFile?.source === 'camera' && previousFile.uri !== nextFile?.uri) {
      safeDeleteCameraFile(previousFile);
    }

    capturePreviewRef.current = nextFile;
    setCapturePreviewFile(nextFile);
  }, []);

  const clearCapturePreviewFile = useCallback(({ deleteFile = true } = {}) => {
    const currentFile = capturePreviewRef.current;
    if (deleteFile) {
      safeDeleteCameraFile(currentFile);
    }

    capturePreviewRef.current = null;
    setCapturePreviewFile(null);
  }, []);

  const clearSelectedDocumentFile = useCallback(() => {
    replaceSelectedDocumentFile(null);
    setDocumentError('');
  }, [replaceSelectedDocumentFile]);

  const validateDocumentCandidate = useCallback(async (file, typeValue, { showAlert = true, source = 'selected', onRetake } = {}) => {
    const currentType = getDocumentValidationType(typeValue);
    const fileKey = getDocumentFileKey(file);

    if (!file || !currentType) {
      setDocumentValidation(INITIAL_DOCUMENT_VALIDATION);
      return false;
    }

    if (validationLockRef.current) {
      return false;
    }

    const requestId = validationRequestRef.current + 1;
    validationRequestRef.current = requestId;
    validationLockRef.current = true;
    setIsValidatingDocument(true);
    setDocumentError('');
    setIsValidationMessageDismissed(false);
    setDocumentValidation({
      status: documentValidatorRef.current?.isReady() ? 'validating' : 'preparing',
      title: documentValidatorRef.current?.isReady() ? 'Validating document' : 'Preparing document validator',
      message: documentValidatorRef.current?.isReady() ? 'Validating document...' : 'Preparing document validator...',
      fileKey,
      documentType: currentType,
    });

    try {
      const result = await validateEmployeeDocument({
        file,
        documentType: currentType,
        analyze: (candidate, candidateType) => documentValidatorRef.current.analyze(candidate, candidateType),
      });

      if (validationRequestRef.current !== requestId || !mountedRef.current) {
        return false;
      }

      const nextValidation = {
        ...result,
        fileKey,
        documentType: currentType,
      };

      setDocumentValidation(nextValidation);

      if (result.status !== 'valid') {
        const message = result.message || 'The selected document could not be validated.';

        if (showAlert) {
          const title = result.title || (
            result.status === 'unreadable'
              ? 'Unable to Read Document'
              : result.status === 'error'
                ? 'Unable to Validate Document'
                : `Invalid ${getFriendlyDocumentLabel(typeValue)}`
          );
          const body = source === 'camera' && result.status === 'invalid'
            ? `${message}\n\nPlease retake the photo or upload the correct document.`
            : message;

          const actions = source === 'camera'
            ? [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Retake', onPress: onRetake },
              ]
            : undefined;

          Alert.alert(title, body, actions);
        }

        return false;
      }

      return true;
    } catch (error) {
      if (validationRequestRef.current === requestId && mountedRef.current) {
        const nextValidation = {
          status: 'error',
          title: 'Unable to Validate Document',
          message: error?.message || 'Document validation is temporarily unavailable. Please try again.',
          fileKey,
          documentType: currentType,
        };
        setDocumentValidation(nextValidation);
        if (showAlert) {
          const actions = source === 'camera'
            ? [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Retake', onPress: onRetake },
              ]
            : undefined;

          Alert.alert(nextValidation.title, nextValidation.message, actions);
        }
      }
      return false;
    } finally {
      if (validationRequestRef.current === requestId) {
        validationLockRef.current = false;
        if (mountedRef.current) {
          setIsValidatingDocument(false);
        }
      }
    }
  }, []);

  const acceptCapturedDocumentPhoto = useCallback(() => {
    if (!capturePreviewRef.current) return;
    const acceptedFile = capturePreviewRef.current;
    replaceSelectedDocumentFile(acceptedFile);
    setDocumentValidation({
      status: 'valid',
      title: `Valid ${getFriendlyDocumentLabel(documentType)}`,
      message: '',
      fileKey: getDocumentFileKey(acceptedFile),
      documentType: getDocumentValidationType(documentType),
    });
    clearCapturePreviewFile({ deleteFile: false });
    setDirty(true);
  }, [clearCapturePreviewFile, documentType, replaceSelectedDocumentFile]);

  const handleDocumentTypeChange = useCallback((value) => {
    validationRequestRef.current += 1;
    validationLockRef.current = false;
    setIsValidatingDocument(false);
    setDocumentValidation(INITIAL_DOCUMENT_VALIDATION);
    setIsValidationMessageDismissed(false);
    setDocumentError('');
    setDocumentType(value);
    if (!value) {
      clearSelectedDocumentFile();
      clearCapturePreviewFile();
      return;
    }
    setDirty(true);

    const currentFile = selectedFileRef.current;
    if (currentFile) {
      setTimeout(() => {
        if (selectedFileRef.current === currentFile) {
          validateDocumentCandidate(currentFile, value, { showAlert: true });
        }
      }, 0);
    }
  }, [clearCapturePreviewFile, clearSelectedDocumentFile, validateDocumentCandidate]);

  const applyProfile = useCallback((nextProfile) => {
    setProfile(nextProfile);
    setEmployeeId(nextProfile.employeeId);
    setPersonal(nextProfile.personal);
    setBank(nextProfile.bank);
    setEducation(nextProfile.education.length ? nextProfile.education : [{ ...EMPTY_EDUCATION }]);
    setExperience(nextProfile.experience.length ? nextProfile.experience : [{ ...EMPTY_EXPERIENCE }]);
    setDocuments(nextProfile.documents);
  }, []);

  const loadAgreementsForEmployee = useCallback(async (targetEmployeeId, { quiet = false, signal } = {}) => {
    if (!targetEmployeeId || !token) {
      setAgreementTemplates([]);
      setPendingAgreements([]);
      setSignedAgreements([]);
      setAgreements([]);
      setSelectedAgreement(null);
      setPendingAgreementCount(0);
      setSignedAgreementCount(0);
      return [];
    }

    if (!quiet) {
      setAgreementLoading(true);
    }
    setAgreementError('');

    try {
      const [templatesPayload, pendingPayload, signedPayload] = await Promise.all([
        getAgreementTemplates(token, { signal }),
        getPendingAgreements(targetEmployeeId, token, { signal }),
        getSignedAgreements(targetEmployeeId, token, { signal }),
      ]);

      const nextTemplates = normalizeAgreements(templatesPayload);
      const nextPending = normalizeAgreements(pendingPayload);
      const nextSigned = normalizeAgreements(signedPayload);
      const nextAgreements = mergeAgreementsWithLifecycle(nextTemplates, nextPending, nextSigned);

      if (mountedRef.current && !signal?.aborted) {
        setAgreementTemplates(nextTemplates);
        setPendingAgreements(nextPending);
        setSignedAgreements(nextSigned);
        setAgreements(nextAgreements);
        setPendingAgreementCount(nextPending.length);
        setSignedAgreementCount(nextSigned.length);

        setAgreementForm((current) => {
          const selectedId = current.agreementId;
          const stillExists = selectedId && nextAgreements.some((item) => String(item.agreementId || item.id) === String(selectedId));
          return stillExists
            ? current
            : { agreementId: '', signatureName: '', signedLocation: '', signatureFile: null };
        });
      }

      return nextAgreements;
    } catch (error) {
      if (mountedRef.current && !signal?.aborted) {
        setAgreementError(error?.message || 'Unable to load employee agreements.');
      }
      throw error;
    } finally {
      if (mountedRef.current && !quiet && !signal?.aborted) {
        setAgreementLoading(false);
      }
    }
  }, [token]);

  const loadSalaryForEmployee = useCallback(async (targetEmployeeId, { signal } = {}) => {
    const requestVersion = ++salaryLoadVersionRef.current;
    if (!targetEmployeeId || !token) {
      setSalary({ ...EMPTY_SALARY });
      setSalaryStatus('idle');
      setSalaryError('');
      return 'idle';
    }

    setSalaryStatus('loading');
    setSalaryError('');
    try {
      const payload = await getEmployeeSalaryStructure(targetEmployeeId, token, { signal });
      if (
        signal?.aborted ||
        !mountedRef.current ||
        requestVersion !== salaryLoadVersionRef.current ||
        salaryDirtyRef.current
      ) {
        return 'stale';
      }

      if (hasSalaryStructure(payload)) {
        setSalary(normalizeSalaryStructure(payload));
        setSalaryStatus('existing');
        return 'existing';
      }

      setSalary({ ...EMPTY_SALARY });
      setSalaryStatus('missing');
      return 'missing';
    } catch (error) {
      if (signal?.aborted || requestVersion !== salaryLoadVersionRef.current || !mountedRef.current) {
        return 'stale';
      }
      if (error?.status === 404) {
        setSalary({ ...EMPTY_SALARY });
        setSalaryStatus('missing');
        setSalaryError('');
        return 'missing';
      }
      setSalaryStatus('error');
      setSalaryError(error?.message || 'Unable to load salary structure.');
      return 'error';
    }
  }, [token]);

  const loadAll = useCallback(async ({ refresh = false } = {}) => {
    if (!token) {
      salaryLoadVersionRef.current += 1;
      salaryDirtyRef.current = false;
      setSalary({ ...EMPTY_SALARY });
      setSalaryStatus('idle');
      setSalaryError('');
      setLoading(false);
      setRefreshing(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setApiError('');
    salaryLoadVersionRef.current += 1;
    salaryDirtyRef.current = false;
    setSalary({ ...EMPTY_SALARY });
    setSalaryStatus('loading');
    setSalaryError('');
    if (refresh) setRefreshing(true);
    else setLoading(true);

    try {
      const [profileResult, departmentResult] = await Promise.allSettled([
        getMyEmployeeDetails(token, { signal: controller.signal }),
        getDepartments(token, { signal: controller.signal }),
      ]);

      if (controller.signal.aborted) return;

      if (departmentResult.status === 'fulfilled') {
        setDepartments(normalizeDepartments(departmentResult.value));
      }

      if (profileResult.status !== 'fulfilled') {
        throw profileResult.reason;
      }

      const normalizedProfile = normalizeEmployeeProfile(profileResult.value);
      applyProfile(normalizedProfile);

      if (normalizedProfile.employeeId) {
        const [documentResult, checklistResult, agreementsResult] = await Promise.allSettled([
          getEmployeeDocuments(normalizedProfile.employeeId, token, { signal: controller.signal }),
          getDocumentChecklist(normalizedProfile.employeeId, token, { signal: controller.signal }),
          loadAgreementsForEmployee(normalizedProfile.employeeId, { quiet: true, signal: controller.signal }),
          loadSalaryForEmployee(normalizedProfile.employeeId, { signal: controller.signal }),
        ]);

        if (documentResult.status === 'fulfilled') {
          setDocuments(normalizeDocuments(documentResult.value));
        }
        if (checklistResult.status === 'fulfilled') {
          setDocumentChecklist(normalizeDocumentChecklist(checklistResult.value));
        }
        if (agreementsResult.status !== 'fulfilled' && mountedRef.current) {
          setAgreementError(agreementsResult.reason?.message || 'Unable to load employee agreements.');
        }
      } else {
        setSalaryStatus('idle');
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setApiError(error?.message || 'Unable to load employee profile.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setRefreshing(false);
        setDirty(false);
      }
    }
  }, [applyProfile, loadAgreementsForEmployee, loadSalaryForEmployee, token]);

  const refreshDocuments = useCallback(async ({ quiet = false } = {}) => {
    if (!employeeId || !token) {
      return { documents: [], checklist: [] };
    }

    if (!quiet) {
      setIsLoadingDocuments(true);
      setIsLoadingChecklist(true);
    }
    setDocumentError('');
    setChecklistError('');

    try {
      const [documentsResult, checklistResult] = await Promise.allSettled([
        getEmployeeDocuments(employeeId, token),
        getDocumentChecklist(employeeId, token),
      ]);

      let nextDocuments = documents;
      let nextChecklist = documentChecklist;

      if (documentsResult.status === 'fulfilled') {
        nextDocuments = normalizeDocuments(documentsResult.value);
        if (mountedRef.current) {
          setDocuments(nextDocuments);
        }
      } else if (mountedRef.current) {
        setDocumentError(documentsResult.reason?.message || 'Unable to refresh uploaded documents.');
      }

      if (checklistResult.status === 'fulfilled') {
        nextChecklist = normalizeDocumentChecklist(checklistResult.value);
        if (mountedRef.current) {
          setDocumentChecklist(nextChecklist);
        }
      } else if (mountedRef.current) {
        setChecklistError(checklistResult.reason?.message || 'Unable to load document checklist.');
      }

      if (documentsResult.status !== 'fulfilled' || checklistResult.status !== 'fulfilled') {
        throw new Error('Unable to refresh document details.');
      }

      return {
        documents: nextDocuments,
        checklist: nextChecklist,
      };
    } finally {
      if (mountedRef.current && !quiet) {
        setIsLoadingDocuments(false);
        setIsLoadingChecklist(false);
      }
    }
  }, [documentChecklist, documents, employeeId, token]);

  useEffect(() => {
    loadAll();
    return () => abortRef.current?.abort();
  }, [loadAll]);

  useEffect(() => {
    if (step === 4 && activeDocumentTab === 'documents' && employeeId && token) {
      refreshDocuments({ quiet: true }).catch(() => {});
    }
    if (step === 4 && activeDocumentTab === 'agreements' && employeeId && token) {
      loadAgreementsForEmployee(employeeId).catch(() => {});
    }
    // Intentionally tied to the visible Step 5 tab instead of every document/agreement state change.
  }, [activeDocumentTab, employeeId, loadAgreementsForEmployee, step, token]);

  useEffect(() => {
    const nextAgreement = agreements.find((item) =>
      String(item.agreementId || item.id) === String(agreementForm.agreementId)
    ) || null;
    setSelectedAgreement(nextAgreement);
  }, [agreementForm.agreementId, agreements]);

  const handleRefresh = useCallback(() => {
    if (isEditMode && dirty) {
      Alert.alert('Unsaved changes', 'Save or discard your changes before refreshing employee details.');
      return;
    }
    loadAll({ refresh: true });
  }, [dirty, isEditMode, loadAll]);

  const enterEditMode = useCallback(() => {
    setErrors({});
    setApiError('');
    setSuccess('');
    clearCompletedSteps();
    setIsEditMode(true);
  }, [clearCompletedSteps]);

  const exitEditMode = useCallback(() => {
    const finishExit = () => {
      setErrors({});
      setApiError('');
      setSuccess('');
      setDirty(false);
      setDocumentType('');
      clearSelectedDocumentFile();
      clearCapturePreviewFile();
      setSignatureCapturePreview(null);
      setAgreementForm({ agreementId: '', signatureName: '', signedLocation: '', signatureFile: null });
      clearCompletedSteps();
      setIsEditMode(false);
      loadAll({ refresh: true });
    };

    if (!dirty) {
      finishExit();
      return;
    }

    Alert.alert('Discard unsaved changes?', 'Your current step has unsaved changes.', [
      { text: 'Keep Editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: finishExit },
    ]);
  }, [clearCapturePreviewFile, clearCompletedSteps, clearSelectedDocumentFile, dirty, loadAll]);

  const updatePersonal = (key, value) => {
    if (!isEditMode) return;
    setPersonal((current) => ({ ...current, [key]: value }));
    setDirty(true);
  };

  const updateBank = (key, value) => {
    if (!isEditMode) return;
    setBank((current) => ({ ...current, [key]: value }));
    setDirty(true);
  };

  const updateSalary = (key, value) => {
    if (!isEditMode) return;
    if (!/^\d*$/.test(value)) {
      setErrors((current) => ({
        ...current,
        salary: {
          ...(current.salary || {}),
          [key]: 'Amount must contain numbers only.',
        },
      }));
      return;
    }
    if (value.length > 10) {
      setErrors((current) => ({
        ...current,
        salary: {
          ...(current.salary || {}),
          [key]: 'Maximum 10 digits allowed.',
        },
      }));
      return;
    }
    setSalary((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({
      ...current,
      salary: {
        ...(current.salary || {}),
        [key]: '',
      },
    }));
    salaryDirtyRef.current = true;
    setDirty(true);
  };

  const updateList = (setter, index, key, value) => {
    if (!isEditMode) return;
    setter((current) => current.map((item, itemIndex) => (itemIndex === index ? { ...item, [key]: value } : item)));
    setDirty(true);
  };

  const updateExperienceDate = (index, key, value) => {
    if (!isEditMode) return;
    setExperience((current) =>
      current.map((item, itemIndex) => {
        if (itemIndex !== index) return item;
        if (key === 'fromDate') {
          const nextToDate = item.toDate && value && item.toDate <= value ? '' : item.toDate;
          return { ...item, fromDate: value, toDate: nextToDate };
        }
        return { ...item, [key]: value };
      })
    );
    setErrors((current) => {
      const rowKey = `experience-${index}`;
      if (!current[rowKey]) return current;
      const nextRowErrors = { ...current[rowKey] };
      delete nextRowErrors[key];
      if (key === 'fromDate') delete nextRowErrors.toDate;
      if (!Object.keys(nextRowErrors).length) {
        const nextErrors = { ...current };
        delete nextErrors[rowKey];
        return nextErrors;
      }
      return { ...current, [rowKey]: nextRowErrors };
    });
    setDirty(true);
  };

  const goToStep = (targetStep) => {
    if (isEditMode && dirty) {
      Alert.alert('Discard unsaved changes?', 'Your current step has unsaved changes.', [
        { text: 'Keep Editing', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => {
            setDirty(false);
            setStep(targetStep);
            setSuccess('');
          },
        },
      ]);
      return;
    }
    setSuccess('');
    setStep(targetStep);
  };

  const afterSave = async ({ completedStep, nextStep, message }) => {
    await loadAll({ refresh: true });
    setDirty(false);
    setSuccess(message);
    markStepCompleted(completedStep);
    setMaxStep((current) => Math.max(current, nextStep));
    setStep(nextStep);
  };

  const validatePersonal = () => {
    const next = {};
    if (!personal.employeeId.trim()) next.employeeId = 'Employee ID is required.';
    if (!personal.firstName.trim()) next.firstName = 'First name is required.';
    if (!personal.lastName.trim()) next.lastName = 'Last name is required.';
    if (!personal.gender) next.gender = 'Gender is required.';
    if (!personal.maritalStatus) next.maritalStatus = 'Marital status is required.';
    if (!personal.dob) next.dob = 'Date of birth is required.';
    if (!/^\d{10}$/.test(personal.phone.trim())) next.phone = 'Phone number must be 10 digits.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(personal.email.trim())) next.email = 'Enter a valid email.';
    if (!/^\d{12}$/.test(personal.aadhaar.trim())) next.aadhaar = 'Aadhaar must be 12 digits.';
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(personal.pan.trim().toUpperCase())) next.pan = 'Enter a valid PAN.';
    if (!personal.bloodGroup) next.bloodGroup = 'Blood group is required.';
    if (!personal.department) next.department = 'Department is required.';
    if (!personal.designation) next.designation = 'Designation is required.';
    if (!personal.joiningDate) next.joiningDate = 'Date of joining is required.';
    ['houseNo', 'street', 'city', 'district', 'state', 'country'].forEach((key) => {
      if (!personal[key].trim()) next[key] = 'Required.';
    });
    if (!/^\d{6}$/.test(personal.pincode.trim())) next.pincode = 'Pincode must be 6 digits.';
    setErrors(next);
    return next;
  };

  const validateBank = () => {
    const next = {};
    const finalBank = bank.bankName === 'Others' ? bank.manualBank : bank.bankName;
    if (!finalBank.trim()) next.bankName = 'Bank name is required.';
    if (!bank.accountHolder.trim()) next.accountHolder = 'Account holder name is required.';
    if (!bank.accountNumber.trim()) next.accountNumber = 'Account number is required.';
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(bank.ifsc.trim().toUpperCase())) next.ifsc = 'Enter a valid IFSC code.';
    if (!bank.branch.trim()) next.branch = 'Branch name is required.';
    setErrors(next);
    return next;
  };

  const validateEducation = () => {
    const next = {};
    const seen = new Set();
    education.forEach((item, index) => {
      const filled = Object.values(item).some((value) => String(value || '').trim());
      if (!filled) return;
      const degree = item.qualification === 'Other' ? item.customQualification : item.qualification;
      const rowErrors = {};
      if (!degree.trim()) rowErrors.qualification = 'Qualification required.';
      if (!item.university.trim()) rowErrors.university = 'University required.';
      if (!/^\d{4}$/.test(item.year.trim())) rowErrors.year = 'Valid year required.';
      if (!item.percentage.trim()) rowErrors.percentage = 'Percentage/CGPA required.';
      if (!item.specialization.trim()) rowErrors.specialization = 'Specialization required.';
      const duplicateKey = `${degree.toLowerCase()}::${item.university.trim().toLowerCase()}::${item.year.trim()}`;
      if (degree && item.university && item.year && seen.has(duplicateKey)) rowErrors.duplicate = 'Duplicate education entry.';
      seen.add(duplicateKey);
      if (Object.keys(rowErrors).length) next[`education-${index}`] = rowErrors;
    });
    setErrors(next);
    return next;
  };

  const validateExperience = () => {
    const next = {};
    experience.forEach((item, index) => {
      const filled = Object.values(item).some((value) => String(value || '').trim());
      if (!filled) return;
      const rowErrors = {};
      if (!item.company.trim()) rowErrors.company = 'Company required.';
      if (!item.designation.trim()) rowErrors.designation = 'Designation required.';
      if (!item.fromDate) rowErrors.fromDate = 'From date required.';
      if (!item.toDate) rowErrors.toDate = 'To date required.';
      if (item.fromDate && item.toDate && new Date(`${item.toDate}T00:00:00`) <= new Date(`${item.fromDate}T00:00:00`)) {
        rowErrors.toDate = 'To date must be after from date.';
      }
      if (!item.reason.trim()) rowErrors.reason = 'Reason required.';
      if (!item.description.trim()) rowErrors.description = 'Description required.';
      if (Object.keys(rowErrors).length) next[`experience-${index}`] = rowErrors;
    });
    setErrors(next);
    return next;
  };

  const savePersonal = async () => {
    if (!isEditMode) return;
    const next = validatePersonal();
    if (Object.keys(next).length) return Alert.alert('Validation', firstError(next));
    setSaving(true);
    setApiError('');
    try {
      const payload = buildPersonalPayload(personal);
      await savePersonalInfo(payload, personal.employeeId, profile?.hasPersonal, token);
      setEmployeeId(personal.employeeId);
      await afterSave({
        completedStep: 0,
        nextStep: 1,
        message: 'Personal information updated.',
      });
    } catch (error) {
      setApiError(error?.message || 'Unable to update personal information.');
    } finally {
      setSaving(false);
    }
  };

  const saveSalaryRecord = async (payload) => {
    if (salaryStatus === 'existing') {
      await updateEmployeeSalaryStructure(employeeId, payload, token);
      salaryDirtyRef.current = false;
      return;
    }
    if (salaryStatus !== 'missing') {
      throw new Error('Salary status is unavailable. Reload the salary structure before saving.');
    }

    try {
      await createEmployeeSalaryStructure(payload, token);
    } catch (error) {
      if (!isDuplicateSalaryRecordError(error)) throw error;
      await updateEmployeeSalaryStructure(employeeId, payload, token);
    }
    setSalaryStatus('existing');
    salaryDirtyRef.current = false;
  };

  const saveBank = async ({ skip = false } = {}) => {
    if (!isEditMode) return;
    if (skip) return goToStep(2);
    if (financialSaveLockRef.current || saving) return;
    if (!employeeId) return Alert.alert('Employee ID missing', 'Employee ID is unavailable. Refresh your profile and try again.');
    if (salaryStatus === 'loading') return Alert.alert('Salary is loading', 'Wait for the salary structure to finish loading.');
    if (salaryStatus === 'error') return Alert.alert('Salary unavailable', 'Retry loading the salary structure before saving.');
    if (salaryStatus === 'idle') return Alert.alert('Salary unavailable', 'An employee ID is required before salary details can be saved.');

    const bankErrors = validateBank();
    const salaryErrors = validateSalaryStructure(salary);
    const next = { ...bankErrors, salary: salaryErrors };
    setErrors(next);
    if (Object.keys(bankErrors).length || Object.keys(salaryErrors).length) {
      return Alert.alert(
        'Validation',
        Object.keys(bankErrors).length ? firstError(bankErrors) : firstError(salaryErrors)
      );
    }

    const salaryPayload = buildSalaryPayload(salary, employeeId);
    const salaryNumbers = Object.entries(salaryPayload)
      .filter(([key]) => !['employee_Id', 'isActive'].includes(key))
      .map(([, value]) => value);
    if (!salaryPayload.employee_Id || salaryNumbers.some((value) => !Number.isFinite(value))) {
      return Alert.alert('Validation', 'Salary details contain an invalid amount.');
    }

    financialSaveLockRef.current = true;
    setSaving(true);
    setApiError('');
    let bankSaved = false;
    try {
      await saveBankInfo(buildBankPayload(bank, employeeId), employeeId, profile?.hasBank, token);
      bankSaved = true;
      setProfile((current) => current ? { ...current, hasBank: true } : current);
      await saveSalaryRecord(salaryPayload);
      await afterSave({
        completedStep: 1,
        nextStep: 2,
        message: 'Bank information and salary structure updated.',
      });
    } catch (error) {
      setApiError(bankSaved
        ? `Bank information was saved, but salary could not be saved. ${error?.message || 'Please retry.'}`
        : error?.message || 'Unable to update bank information.');
    } finally {
      financialSaveLockRef.current = false;
      setSaving(false);
    }
  };

  const saveEducation = async () => {
    if (!isEditMode) return;
    const next = validateEducation();
    if (Object.keys(next).length) return Alert.alert('Validation', 'Please complete or remove highlighted education entries.');
    setSaving(true);
    setApiError('');
    try {
      await saveEducationCollection(educationPayload(education, employeeId), employeeId, profile?.hasEducation, token);
      await afterSave({
        completedStep: 2,
        nextStep: 3,
        message: 'Education information updated.',
      });
    } catch (error) {
      setApiError(error?.message || 'Unable to update education information.');
    } finally {
      setSaving(false);
    }
  };

  const saveExperience = async ({ skip = false } = {}) => {
    if (!isEditMode) return;
    if (skip) return goToStep(4);
    const next = validateExperience();
    if (Object.keys(next).length) return Alert.alert('Validation', 'Please complete or remove highlighted experience entries.');
    setSaving(true);
    setApiError('');
    try {
      await saveExperienceCollection(experiencePayload(experience, employeeId), employeeId, profile?.hasExperience, token);
      await afterSave({
        completedStep: 3,
        nextStep: 4,
        message: 'Experience information updated.',
      });
    } catch (error) {
      setApiError(error?.message || 'Unable to update experience information.');
    } finally {
      setSaving(false);
    }
  };

  const handleCaptureDocumentPhoto = async () => {
    if (!isEditMode) return;
    if (!documentType) {
      Alert.alert('Document type required', 'Select a pending document type before capturing a photo.');
      return;
    }
    if (cameraActionLockRef.current || isCapturingDocument || isPreparingCapture || isValidatingDocument || isUploadingDocument || isSavingDocumentsStep) {
      return;
    }

    const selectedTypeKey = normalizeDocumentType(documentType);
    const alreadyUploaded =
      documentChecklist.some((item) => normalizeDocumentType(item.documentType) === selectedTypeKey && item.uploaded) ||
      documents.some((item) => normalizeDocumentType(item.documentType) === selectedTypeKey);

    if (alreadyUploaded) {
      refreshDocuments({ quiet: true }).catch(() => {});
      Alert.alert('Duplicate document', 'This document type is already uploaded.');
      return;
    }

    cameraActionLockRef.current = true;
    setDocumentError('');
    let capturedAsset = null;

    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          'Camera Permission Required',
          'Camera access is required only to capture an employee document. You can still upload an existing PDF or image from your device.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Open Settings', onPress: () => Linking.openSettings() },
          ]
        );
        return;
      }

      setIsCapturingDocument(true);
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 1,
        exif: false,
      });
      setIsCapturingDocument(false);

      if (result.canceled) {
        return;
      }

      capturedAsset = result.assets?.[0] || null;
      if (!capturedAsset?.uri) {
        Alert.alert('Camera unavailable', 'Unable to open the camera on this device.');
        return;
      }

      setIsPreparingCapture(true);
      setIsValidationMessageDismissed(false);
      setDocumentValidation({
        ...INITIAL_DOCUMENT_VALIDATION,
        status: 'preparing',
        title: 'Preparing document',
        message: 'Preparing photo...',
      });
      const processedFile = await compressCapturedDocument(capturedAsset, documentType);
      const isValidCapture = await validateDocumentCandidate(processedFile, documentType, {
        showAlert: true,
        source: 'camera',
        onRetake: () => setTimeout(() => handleCaptureDocumentPhoto(), 0),
      });

      if (!isValidCapture) {
        await safeDeleteCameraFile(processedFile);
        return;
      }

      replaceCapturePreviewFile(processedFile);
    } catch (error) {
      setDocumentValidation((current) => current.status === 'preparing' ? INITIAL_DOCUMENT_VALIDATION : current);
      if (capturedAsset) {
        Alert.alert(
          'Unable to prepare photo',
          error?.message || 'Please retake the image or upload a file from your device.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Retake', onPress: () => setTimeout(() => handleCaptureDocumentPhoto(), 0) },
          ]
        );
      } else {
        Alert.alert('Camera unavailable', error?.message || 'Unable to open the camera on this device.');
      }
    } finally {
      cameraActionLockRef.current = false;
      if (mountedRef.current) {
        setIsCapturingDocument(false);
        setIsPreparingCapture(false);
      }
    }
  };

  const retakeCapturedDocumentPhoto = useCallback(() => {
    clearCapturePreviewFile();
    setTimeout(() => {
      handleCaptureDocumentPhoto();
    }, 0);
  }, [clearCapturePreviewFile, handleCaptureDocumentPhoto]);

  const handleCaptureSignaturePhoto = async () => {
    if (!isEditMode || !selectedAgreement || isAgreementSigned(selectedAgreement) || saving || signatureCameraLockRef.current) return;
    signatureCameraLockRef.current = true;
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Camera Permission Required', 'Camera permission is required to capture a signature image.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 1,
        exif: false,
      });
      if (!result.canceled && result.assets?.[0]?.uri) {
        setSignatureCapturePreview(result.assets[0]);
      }
    } catch {
      Alert.alert('Camera unavailable', 'Unable to capture a signature photo. Please try again or choose an image.');
    } finally {
      signatureCameraLockRef.current = false;
    }
  };

  const useCapturedSignaturePhoto = async () => {
    if (!signatureCapturePreview || signatureCameraLockRef.current) return;
    signatureCameraLockRef.current = true;
    setIsPreparingSignature(true);
    let preparedFile = null;
    try {
      preparedFile = await compressCapturedDocument(
        signatureCapturePreview,
        'Signature Image',
        `PeopleHRSync-Signature-${Date.now()}.jpg`
      );
      const fileInfo = await FileSystem.getInfoAsync(preparedFile.uri);
      if (!fileInfo.exists || !fileInfo.size || fileInfo.size > MAX_SIGNATURE_SIZE) {
        throw new Error('Signature image size is invalid.');
      }
      if (!mountedRef.current) {
        await safeDeleteCameraFile(preparedFile);
        return;
      }
      setAgreementForm((current) => ({ ...current, signatureFile: preparedFile }));
      setSignatureCapturePreview(null);
      setDirty(true);
    } catch {
      await safeDeleteCameraFile(preparedFile);
      Alert.alert('Unable to prepare signature image', 'The captured image could not be reduced below 500 KB. Please retake the photo or choose another image.');
    } finally {
      signatureCameraLockRef.current = false;
      if (mountedRef.current) setIsPreparingSignature(false);
    }
  };

  const promptIosUploadSource = () => new Promise((resolve) => {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        options: ['Photo Library', 'Browse Files', 'Cancel'],
        cancelButtonIndex: 2,
      },
      (buttonIndex) => {
        const chosen = buttonIndex === 0 ? 'photos' : buttonIndex === 1 ? 'files' : null;
        if (!chosen) {
          resolve(null);
          return;
        }
        // Wait for iOS ActionSheet dismissal animation before presenting DocumentPicker/ImagePicker.
        setTimeout(() => resolve(chosen), 260);
      }
    );
  });

  const pickPhotoFromLibrary = async () => {
    try {
      return await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.9,
        exif: false,
      });
    } catch {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Photo Library Permission Required', 'Please allow photo library access in Settings or choose Browse Files instead.');
        return { canceled: true };
      }
      return ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.9,
        exif: false,
      });
    }
  };

  const chooseFile = async ({ signature = false } = {}) => {
    if (!isEditMode) return;
    if (!signature && !documentType) {
      Alert.alert('Document type required', 'Select a document type before choosing a file.');
      return;
    }
    if (!signature && (isCapturingDocument || isPreparingCapture || isValidatingDocument)) return;
    const source = Platform.OS === 'ios' ? await promptIosUploadSource() : 'files';
    if (!source) return;

    if (source === 'photos') {
      const result = await pickPhotoFromLibrary();
      if (result?.canceled) return;
      const asset = result?.assets?.[0];
      if (!asset?.uri) return;

      if (signature) {
        let preparedSignature = null;
        try {
          setIsPreparingSignature(true);
          preparedSignature = await compressCapturedDocument(asset, 'signature', getSignatureCaptureFilename());
          setAgreementForm((current) => ({ ...current, signatureFile: preparedSignature }));
          setDirty(true);
        } catch {
          await safeDeleteCameraFile(preparedSignature);
          Alert.alert('Unable to prepare signature image', 'The selected photo could not be reduced below 500 KB. Please choose another image.');
        } finally {
          if (mountedRef.current) setIsPreparingSignature(false);
        }
        return;
      }

      try {
        setIsPreparingCapture(true);
        setIsValidationMessageDismissed(false);
        setDocumentValidation({
          ...INITIAL_DOCUMENT_VALIDATION,
          status: 'preparing',
          title: 'Preparing document',
          message: 'Preparing photo...',
        });
        const processedPhoto = await compressCapturedDocument(asset, documentType);
        const candidate = { ...processedPhoto, source: 'picker' };
        replaceSelectedDocumentFile(candidate);
        await validateDocumentCandidate(candidate, documentType, {
          showAlert: true,
          source: 'picker',
        });
        setDirty(true);
      } catch (error) {
        setDocumentValidation((current) => (current.status === 'preparing' ? INITIAL_DOCUMENT_VALIDATION : current));
        Alert.alert('Unable to prepare photo', error?.message || 'The selected photo could not be prepared below 500 KB. Please choose another file.');
      } finally {
        if (mountedRef.current) setIsPreparingCapture(false);
      }
      return;
    }

    const result = await DocumentPicker.getDocumentAsync({
      multiple: false,
      copyToCacheDirectory: true,
      type: signature ? ['image/png', 'image/jpeg'] : ['application/pdf', 'image/png', 'image/jpeg'],
    });
    if (result.canceled) return;
    const file = result.assets?.[0];
    if (!file) return;
    const maxSize = signature ? MAX_SIGNATURE_SIZE : MAX_DOCUMENT_SIZE;
    let fileSize = Number(file.size || 0);
    if (!fileSize) {
      try {
        fileSize = await getLocalFileSize(file.uri);
      } catch {
        fileSize = 0;
      }
    }
    const normalizedMime = !signature && getFileExtension(file) === 'pdf' && (!file.mimeType || file.mimeType === 'application/octet-stream')
      ? 'application/pdf'
      : file.mimeType;
    const normalizedFile = { ...file, size: fileSize, mimeType: normalizedMime };
    if (signature && !fileSize) {
      Alert.alert('Unable to open image', 'Please choose a local PNG or JPG signature image.');
      return;
    }
    if (fileSize && fileSize > maxSize) {
      Alert.alert('File too large', signature ? 'Signature image must be 500KB or less.' : 'Document must be 500KB or less.');
      return;
    }
    if (!signature && !isSupportedDocumentFile(normalizedFile)) {
      Alert.alert('Unsupported file', 'Please select a PDF, JPG, JPEG, or PNG file.');
      return;
    }
    if (signature && normalizedFile.mimeType && !['image/png', 'image/jpeg', 'image/jpg'].includes(normalizedFile.mimeType)) {
      Alert.alert('Unsupported file', 'Please select a PNG or JPG signature image.');
      return;
    }
    if (signature) {
      setAgreementForm((current) => ({ ...current, signatureFile: normalizedFile }));
      setDirty(true);
    } else {
      const candidate = { ...normalizedFile, source: 'picker' };
      replaceSelectedDocumentFile(candidate);
      await validateDocumentCandidate(candidate, documentType, {
        showAlert: true,
        source: 'picker',
      });
    }
    setDirty(true);
  };

  const refreshAndVerifyDocuments = useCallback(async (uploadedDocumentType) => {
    const uploadedTypeKey = normalizeDocumentType(uploadedDocumentType);
    const attempts = [0, 500, 1000];

    for (const waitMs of attempts) {
      if (waitMs) {
        await delay(waitMs);
      }

      let refreshed = null;
      try {
        refreshed = await refreshDocuments({ quiet: true });
      } catch {
        refreshed = null;
      }

      const uploadConfirmed = Boolean(refreshed) && (
        refreshed.documents.some((document) =>
          normalizeDocumentType(document.documentType) === uploadedTypeKey
        ) || refreshed.checklist.some((item) =>
          normalizeDocumentType(item.documentType) === uploadedTypeKey && item.uploaded
        )
      );

      if (uploadConfirmed) {
        return true;
      }
    }

    return false;
  }, [refreshDocuments]);

  const uploadDocument = async () => {
    if (!isEditMode) return;
    if (uploadLockRef.current || isUploadingDocument) return;
    if (!employeeId) return Alert.alert('Employee ID missing', 'Employee ID is unavailable. Refresh your profile and try again.');
    if (!documentType) return Alert.alert('Document type required', 'Select a document type.');
    if (!selectedFile) return Alert.alert('File required', 'Select a document file.');
    if (!isSupportedDocumentFile(selectedFile)) return Alert.alert('Unsupported file', 'Please select a PDF, JPG, JPEG, or PNG file.');
    if (selectedFile.size && selectedFile.size > MAX_DOCUMENT_SIZE) return Alert.alert('File too large', 'Document must be 500KB or less.');
    if (isValidatingDocument) return Alert.alert('Validation in progress', 'Please wait until document validation finishes.');

    const selectedTypeKey = normalizeDocumentType(documentType);
    if (
      documentChecklist.some((item) => normalizeDocumentType(item.documentType) === selectedTypeKey && item.uploaded) ||
      documents.some((item) => normalizeDocumentType(item.documentType) === selectedTypeKey)
    ) {
      refreshDocuments({ quiet: true }).catch(() => {});
      return Alert.alert('Duplicate document', 'This document type is already uploaded.');
    }

    if (!hasValidDocumentValidation) {
      const validNow = await validateDocumentCandidate(selectedFile, documentType, {
        showAlert: true,
        source: selectedFile.source || 'selected',
      });

      if (!validNow) {
        return;
      }
    }

    uploadLockRef.current = true;
    setIsUploadingDocument(true);
    setDocumentError('');
    setChecklistError('');
    try {
      await uploadEmployeeDocument({ employeeId, documentType, file: selectedFile }, token);
      const verified = await refreshAndVerifyDocuments(documentType);

      if (!verified) {
        throw new Error('The document upload was accepted, but the document list could not be refreshed. Pull down to verify the upload before trying again.');
      }

      setDocumentType('');
      clearSelectedDocumentFile();
      markStepCompleted(4);
      setDirty(false);
      setSuccess('Document uploaded successfully.');
      Alert.alert('Document Uploaded', 'Your document was uploaded successfully.');
    } catch (error) {
      const message = error?.message || 'Unable to upload document.';
      if (message.toLowerCase().includes('already uploaded')) {
        refreshDocuments({ quiet: true }).catch(() => {});
      }
      setDocumentError(message);
    } finally {
      uploadLockRef.current = false;
      setIsUploadingDocument(false);
    }
  };

  const getIosShareUti = (contentType, filename = '') => {
    const mime = String(contentType || '').toLowerCase();
    const ext = String(filename || '').split('.').pop().toLowerCase();
    if (mime.includes('pdf') || ext === 'pdf') return 'com.adobe.pdf';
    if (mime.includes('png') || ext === 'png') return 'public.png';
    if (mime.includes('jpeg') || mime.includes('jpg') || ext === 'jpg' || ext === 'jpeg') return 'public.jpeg';
    return undefined;
  };

  const isImagePreviewFile = (file, filename = '') => {
    const mime = String(file?.contentType || '').toLowerCase();
    const name = String(filename || file?.filename || file?.uri || '');
    return mime.startsWith('image/') || /\.(jpe?g|png|gif|webp|bmp|heic)$/i.test(name);
  };

  const isPdfPreviewFile = (file, filename = '') => {
    const mime = String(file?.contentType || '').toLowerCase();
    const name = String(filename || file?.filename || file?.uri || '');
    return mime.includes('pdf') || /\.pdf$/i.test(name);
  };

  const shareDownloadedFile = async (file, dialogTitle = 'Save or share document') => {
    const available = await Sharing.isAvailableAsync();
    if (!available) {
      throw new Error('Saving or sharing files is not available on this device.');
    }
    const uti = Platform.OS === 'ios' ? getIosShareUti(file?.contentType, file?.filename) : undefined;
    await Sharing.shareAsync(file.uri, {
      mimeType: file?.contentType || 'application/octet-stream',
      ...(uti ? { UTI: uti } : {}),
      dialogTitle,
    });
  };

  const closeDocumentPreview = useCallback(() => {
    setDocumentPreview((current) => {
      if (current?.file?.uri) {
        FileSystem.deleteAsync(current.file.uri, { idempotent: true }).catch(() => {});
      }
      return null;
    });
  }, []);

  const openFile = async (file) => {
    if (Platform.OS === 'android' && file.contentType?.includes('pdf')) {
      try {
        const contentUri = await FileSystem.getContentUriAsync(file.uri);
        await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
          data: contentUri,
          flags: 1,
          type: 'application/pdf',
        });
        return;
      } catch {
        await shareDownloadedFile(file, 'Open document');
        return;
      }
    }
    await shareDownloadedFile(file, 'Open document');
  };

  const handleDocumentAction = async (document, type) => {
    if (fileAction) return;
    setFileAction(`${type}-${document.id}`);
    try {
      const file = type === 'view'
        ? await viewEmployeeDocument(document.id, token, document.fileName)
        : await downloadEmployeeDocument(document.id, token, document.fileName);
      if (type === 'view') {
        const isImage = isImagePreviewFile(file, document.fileName);
        const isPdf = isPdfPreviewFile(file, document.fileName);
        if (isImage || (isPdf && Platform.OS === 'ios')) {
          setDocumentPreview({ document, file, isImage, isPdf });
        } else {
          await openFile(file);
        }
      } else {
        await shareDownloadedFile(file, 'Save or share document');
      }
    } catch (error) {
      Alert.alert('Document action failed', error?.message || 'Unable to complete document action.');
    } finally {
      setFileAction('');
    }
  };

  const confirmDeleteDocument = (document) => {
    if (!isEditMode) return;
    Alert.alert(`Delete ${getFriendlyDocumentLabel(document.documentType)}?`, 'This removes the uploaded document. You can upload another file afterward.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setFileAction(`delete-${document.id}`);
          try {
            await deleteEmployeeDocument(document.id, token);
            const refreshed = await refreshDocuments({ quiet: true });
            const deleted = !refreshed.documents.some((item) => String(item.id) === String(document.id));
            if (!deleted) {
              throw new Error('The document could not be confirmed as deleted. Please refresh and try again.');
            }
            markStepCompleted(4);
          } catch (error) {
            Alert.alert('Delete failed', error?.message || 'Unable to delete document.');
          } finally {
            setFileAction('');
          }
        },
      },
    ]);
  };

  const handleAgreementAction = async (agreement, type) => {
    if (!agreement || agreementActionLockRef.current || fileAction) return;
    const actionId = getAgreementDisplayId(agreement);
    const actionKey = `${type}-${actionId}`;
    agreementActionLockRef.current = true;
    setFileAction(actionKey);
    try {
      const signed = isAgreementSigned(agreement);
      if ((type === 'signed' || type === 'download') && !signed) {
        Alert.alert('Signed agreement unavailable', 'This agreement has not been signed yet.');
        return;
      }

      const file =
        type === 'view'
          ? await viewAgreementDocument(agreement, token, getAgreementFileName(agreement))
          : type === 'signed'
            ? await viewSignedAgreementDocument(agreement, token, getAgreementFileName(agreement, true))
            : await downloadSignedAgreementDocument(agreement, token, getAgreementFileName(agreement, true));
      if (type === 'download') {
        await Sharing.shareAsync(file.uri, { mimeType: file.contentType, dialogTitle: 'Save or share agreement' });
      } else {
        await openFile(file);
      }
    } catch (error) {
      Alert.alert('Agreement action failed', error?.message || 'Unable to complete agreement action.');
    } finally {
      agreementActionLockRef.current = false;
      setFileAction('');
    }
  };

  const submitAgreement = async () => {
    if (agreementSubmissionLockRef.current || saving) return;
    if (!isEditMode) {
      Alert.alert('Edit required', 'Tap Edit before submitting an agreement.');
      return;
    }
    const agreement = selectedAgreement || agreements.find((item) => String(item.agreementId || item.id) === String(agreementForm.agreementId));
    if (!agreement) return Alert.alert('Agreement required', 'Select an agreement.');
    if (isAgreementSigned(agreement)) return Alert.alert('Already signed', 'This agreement has already been signed.');
    if (!agreement.agreementCode) return Alert.alert('Agreement code missing', 'Agreement code is unavailable. Refresh and try again.');
    if (!employeeId) return Alert.alert('Employee ID missing', 'Employee ID is unavailable. Refresh your profile and try again.');
    if (!agreementForm.signatureName.trim()) return Alert.alert('Signature name required', 'Enter your signature name.');
    if (!agreementForm.signedLocation.trim()) return Alert.alert('Signed location required', 'Enter the signed location.');
    if (!agreementForm.signatureFile) return Alert.alert('Signature image required', 'Select a signature image.');
    if (agreementForm.signatureFile.mimeType && !['image/png', 'image/jpeg', 'image/jpg'].includes(agreementForm.signatureFile.mimeType)) {
      return Alert.alert('Unsupported file', 'Please select a PNG or JPG signature image.');
    }
    agreementSubmissionLockRef.current = true;
    setSaving(true);
    setAgreementError('');
    setApiError('');
    try {
      await signEmployeeAgreement({
        agreementCode: agreement.agreementCode,
        employeeId,
        signatureName: agreementForm.signatureName.trim(),
        signedLocation: agreementForm.signedLocation.trim(),
        signatureFile: agreementForm.signatureFile,
      }, token);
      const selectedId = agreement.agreementId || agreement.id;
      setAgreementForm({ agreementId: selectedId, signatureName: '', signedLocation: '', signatureFile: null });
      await loadAgreementsForEmployee(employeeId, { quiet: true });
      markStepCompleted(4);
      setDirty(false);
      setSuccess('Agreement signed successfully.');
    } catch (error) {
      setAgreementError(error?.message || 'Unable to sign agreement.');
    } finally {
      agreementSubmissionLockRef.current = false;
      setSaving(false);
    }
  };

  const continueFromDocuments = async () => {
    if (isUploadingDocument || isSavingDocumentsStep) return;
    if (selectedFile || documentType) {
      Alert.alert(
        'Upload pending',
        'You selected a file but have not uploaded it yet. Upload it or remove the selection before continuing.'
      );
      return;
    }

    setIsSavingDocumentsStep(true);
    try {
      setDirty(false);
      setMaxStep((current) => Math.max(current, 5));
      setStep(5);
    } finally {
      setIsSavingDocumentsStep(false);
    }
  };

  const finishReview = async () => {
    if (!isEditMode) return;
    if (saving) return;
    setSaving(true);
    setApiError('');
    try {
      const latestProfile = normalizeEmployeeProfile(await getMyEmployeeDetails(token));
      applyProfile(latestProfile);
      await refreshUserIdentity?.();
      setDirty(false);
      setSuccess('');
      setIsEditMode(false);
      clearCompletedSteps();
      setStep(0);
      setMaxStep((current) => Math.max(current, 5));
      setFinishSuccessVisible(true);
      setTimeout(() => setFinishSuccessVisible(false), 1800);
      setTimeout(() => scrollRef.current?.scrollTo({ y: 0, animated: true }), 50);
    } catch (error) {
      setApiError(error?.message || 'Unable to confirm your latest employee profile.');
    } finally {
      setSaving(false);
    }
  };

  const ReadOnlyField = useCallback(({ editable = true, onFocus, onBlur, ...props }) => (
    <Field
      {...props}
      editable={isEditMode && editable}
      onFocus={(event, input) => {
        handleInputFocus(event, input);
        onFocus?.(event, input);
      }}
      onBlur={(event, input) => {
        handleInputBlur(event, input);
        onBlur?.(event, input);
      }}
    />
  ), [handleInputBlur, handleInputFocus, isEditMode]);

  const ReadOnlyOptionField = useCallback((props) => (
    <OptionField {...props} disabled={!isEditMode} />
  ), [isEditMode]);

  const ReadOnlySelectionField = useCallback(({ disabled = false, ...props }) => (
    <SelectionField {...props} disabled={!isEditMode || disabled} />
  ), [isEditMode]);

  const ReadOnlyDateField = useCallback((props) => (
    <DateField {...props} disabled={!isEditMode} />
  ), [isEditMode]);

  const StepActions = useCallback(({ onBack, onSkip, onNext, nextLabel, loading = saving, disabled = false }) => (
    isEditMode ? (
      <ActionRow
        step={step}
        loading={loading}
        disabled={disabled}
        onBack={onBack}
        onSkip={onSkip}
        onNext={onNext}
        nextLabel={nextLabel}
      />
    ) : (
      <ViewNavigationRow step={step} onBack={() => goToStep(step - 1)} onNext={() => goToStep(step + 1)} />
    )
  ), [goToStep, isEditMode, saving, step]);

  const renderPersonal = () => (
    <>
      <Section title="Personal Information">
        <ReadOnlyField label="Employee ID" value={personal.employeeId} onChangeText={(value) => updatePersonal('employeeId', value)} error={errors.employeeId} editable={!employeeId} autoCapitalize="characters" />
        <ReadOnlyField label="First Name" value={personal.firstName} onChangeText={(value) => updatePersonal('firstName', value)} error={errors.firstName} />
        <ReadOnlyField label="Middle Name" value={personal.middleName} onChangeText={(value) => updatePersonal('middleName', value)} />
        <ReadOnlyField label="Last Name" value={personal.lastName} onChangeText={(value) => updatePersonal('lastName', value)} error={errors.lastName} />
        <ReadOnlyOptionField label="Gender" value={personal.gender} options={GENDER_OPTIONS} onChange={(value) => updatePersonal('gender', value)} error={errors.gender} />
        <ReadOnlyOptionField label="Marital Status" value={personal.maritalStatus} options={MARITAL_OPTIONS} onChange={(value) => updatePersonal('maritalStatus', value)} error={errors.maritalStatus} />
        <ReadOnlyDateField label="Date of Birth" value={personal.dob} onChange={(value) => updatePersonal('dob', value)} error={errors.dob} />
        <ReadOnlyField label="Phone Number" value={personal.phone} onChangeText={(value) => updatePersonal('phone', value.replace(/[^\d]/g, '').slice(0, 10))} error={errors.phone} keyboardType="phone-pad" />
        <ReadOnlyField label="Email" value={personal.email} onChangeText={(value) => updatePersonal('email', value)} error={errors.email} keyboardType="email-address" autoCapitalize="none" />
        <ReadOnlyField label="Aadhaar Number" value={personal.aadhaar} onChangeText={(value) => updatePersonal('aadhaar', value.replace(/[^\d]/g, '').slice(0, 12))} error={errors.aadhaar} keyboardType="number-pad" />
        <ReadOnlyField label="PAN Number" value={personal.pan} onChangeText={(value) => updatePersonal('pan', value.toUpperCase().slice(0, 10))} error={errors.pan} autoCapitalize="characters" />
        <ReadOnlyOptionField label="Blood Group" value={personal.bloodGroup} options={BLOOD_GROUP_OPTIONS} onChange={(value) => updatePersonal('bloodGroup', value)} error={errors.bloodGroup} />
      </Section>
      <Section title="Employment Information">
        <ReadOnlySelectionField label="Department" value={personal.department} options={departments.length ? departments : [personal.department].filter(Boolean)} onChange={(value) => updatePersonal('department', value)} error={errors.department} placeholder="Select department" />
        <ReadOnlySelectionField label="Designation" value={personal.designation} options={DESIGNATION_OPTIONS} onChange={(value) => updatePersonal('designation', value)} error={errors.designation} placeholder="Select designation" />
        <ReadOnlyDateField label="Date of Joining" value={personal.joiningDate} onChange={(value) => updatePersonal('joiningDate', value)} error={errors.joiningDate} />
      </Section>
      <Section title="Address Information">
        <ReadOnlyField label="House Number" value={personal.houseNo} onChangeText={(value) => updatePersonal('houseNo', value)} error={errors.houseNo} />
        <ReadOnlyField label="Street / Area" value={personal.street} onChangeText={(value) => updatePersonal('street', value)} error={errors.street} />
        <ReadOnlyField label="City / Village" value={personal.city} onChangeText={(value) => updatePersonal('city', value)} error={errors.city} />
        <ReadOnlyField label="District" value={personal.district} onChangeText={(value) => updatePersonal('district', value)} error={errors.district} />
        <ReadOnlyField label="State" value={personal.state} onChangeText={(value) => updatePersonal('state', value)} error={errors.state} />
        <ReadOnlyField label="Country" value={personal.country} onChangeText={(value) => updatePersonal('country', value)} error={errors.country} />
        <ReadOnlyField label="Pincode" value={personal.pincode} onChangeText={(value) => updatePersonal('pincode', value.replace(/[^\d]/g, '').slice(0, 6))} error={errors.pincode} keyboardType="number-pad" />
      </Section>
      <StepActions onBack={() => goToStep(step - 1)} onNext={savePersonal} />
    </>
  );

  const renderBank = () => (
    <>
      <Section title="Bank Information">
        <ReadOnlyField label="Customer ID" value={bank.customerId} onChangeText={(value) => updateBank('customerId', value)} />
        <ReadOnlySelectionField label="Bank Name" value={bank.bankName} options={BANK_OPTIONS} onChange={(value) => updateBank('bankName', value)} error={errors.bankName} placeholder="Select bank" />
        {bank.bankName === 'Others' && <ReadOnlyField label="Enter Bank Name" value={bank.manualBank} onChangeText={(value) => updateBank('manualBank', value)} error={errors.bankName} />}
        <ReadOnlyField label="Account Holder Name" value={bank.accountHolder} onChangeText={(value) => updateBank('accountHolder', value)} error={errors.accountHolder} />
        <ReadOnlyField label="Account Number" value={bank.accountNumber} onChangeText={(value) => updateBank('accountNumber', value.replace(/[^\d]/g, ''))} error={errors.accountNumber} keyboardType="number-pad" />
        <ReadOnlyField label="IFSC Code" value={bank.ifsc} onChangeText={(value) => updateBank('ifsc', value.toUpperCase().slice(0, 11))} error={errors.ifsc} autoCapitalize="characters" />
        <ReadOnlyField label="Branch Name" value={bank.branch} onChangeText={(value) => updateBank('branch', value)} error={errors.branch} />
        <ReadOnlyField label="UAN Number" value={bank.uan} onChangeText={(value) => updateBank('uan', value)} />
        <ReadOnlyField label="PF Account Number" value={bank.pf} onChangeText={(value) => updateBank('pf', value)} />
      </Section>
      <Section title="Salary Structure">
        <Text style={styles.sectionDescription}>Fill these fields according to your offer letter salary structure.</Text>
        {salaryStatus === 'loading' && (
          <View style={styles.inlineLoadingRow}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={styles.helperText}>Loading salary structure...</Text>
          </View>
        )}
        {salaryStatus === 'error' && (
          <TouchableOpacity
            style={styles.inlineErrorBox}
            onPress={() => loadSalaryForEmployee(employeeId)}
            accessibilityRole="button"
            accessibilityLabel="Retry loading salary structure"
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.employeeEdit.error} />
            <Text style={styles.inlineErrorText}>{salaryError}</Text>
            <Text style={styles.inlineRetryText}>Retry</Text>
          </TouchableOpacity>
        )}
        <ReadOnlyField label="Employee ID" value={employeeId} editable={false} />
        <ReadOnlyField label="Annual CTC (Without Variable Pay)" value={salary.annualCTC} onChangeText={(value) => updateSalary('annualCTC', value)} error={salaryFieldErrors.annualCTC} editable={salaryReady} keyboardType="number-pad" maxLength={10} placeholder="Enter annual CTC" />
        <ReadOnlyField label="Basic Salary (Monthly)" value={salary.basicSalary} onChangeText={(value) => updateSalary('basicSalary', value)} error={salaryFieldErrors.basicSalary} editable={salaryReady} keyboardType="number-pad" maxLength={10} placeholder="Enter basic salary" />
        <ReadOnlyField label="HRA (Monthly)" value={salary.hra} onChangeText={(value) => updateSalary('hra', value)} error={salaryFieldErrors.hra} editable={salaryReady} keyboardType="number-pad" maxLength={10} placeholder="Enter HRA amount" />
        <ReadOnlyField label="Conveyance Allowance (Monthly)" value={salary.conveyanceAllowance} onChangeText={(value) => updateSalary('conveyanceAllowance', value)} error={salaryFieldErrors.conveyanceAllowance} editable={salaryReady} keyboardType="number-pad" maxLength={10} placeholder="Enter conveyance allowance" />
        <ReadOnlyField label="Medical Allowance (Monthly)" value={salary.medicalAllowance} onChangeText={(value) => updateSalary('medicalAllowance', value)} error={salaryFieldErrors.medicalAllowance} editable={salaryReady} keyboardType="number-pad" maxLength={10} placeholder="Enter medical allowance" />
        <ReadOnlyField label="Special Allowance (Monthly)" value={salary.specialAllowance} onChangeText={(value) => updateSalary('specialAllowance', value)} error={salaryFieldErrors.specialAllowance} editable={salaryReady} keyboardType="number-pad" maxLength={10} placeholder="Enter special allowance" />
        <ReadOnlyField label="Employee PF (Monthly)" value={salary.employeePF} onChangeText={(value) => updateSalary('employeePF', value)} error={salaryFieldErrors.employeePF} editable={salaryReady} keyboardType="number-pad" maxLength={10} placeholder="Enter employee PF" />
        <ReadOnlyField label="Employer PF (Monthly)" value={salary.employerPF} onChangeText={(value) => updateSalary('employerPF', value)} error={salaryFieldErrors.employerPF} editable={salaryReady} keyboardType="number-pad" maxLength={10} placeholder="Enter employer PF" />
        <ReadOnlyField label="Professional Tax (Monthly)" value={salary.professionalTax} onChangeText={(value) => updateSalary('professionalTax', value)} error={salaryFieldErrors.professionalTax} editable={salaryReady} keyboardType="number-pad" maxLength={10} placeholder="Enter professional tax" />
        <ReadOnlyField label="TDS (Monthly If Applicable)" value={salary.tds} onChangeText={(value) => updateSalary('tds', value)} error={salaryFieldErrors.tds} editable={salaryReady} keyboardType="number-pad" maxLength={10} placeholder="Enter TDS amount" />
        <ReadOnlyField label="Other Deduction (Monthly)" value={salary.otherDeduction} onChangeText={(value) => updateSalary('otherDeduction', value)} error={salaryFieldErrors.otherDeduction} editable={salaryReady} keyboardType="number-pad" maxLength={10} placeholder="Enter other deduction" />
      </Section>
      <StepActions
        onBack={() => goToStep(step - 1)}
        onSkip={() => saveBank({ skip: true })}
        onNext={() => saveBank()}
        nextLabel={profile?.hasBank ? 'Update & Next' : 'Save & Next'}
      />
    </>
  );

  const renderEducation = () => (
    <>
      {education.map((item, index) => {
        const rowErrors = errors[`education-${index}`] || {};
        return (
          <Section key={`education-${index}`} title={`Education ${index + 1}`}>
            <ReadOnlySelectionField label="Qualification" value={item.qualification} options={QUALIFICATION_OPTIONS} onChange={(value) => updateList(setEducation, index, 'qualification', value)} error={rowErrors.qualification} placeholder="Select qualification" />
            {item.qualification === 'Other' && <ReadOnlyField label="Custom Qualification" value={item.customQualification} onChangeText={(value) => updateList(setEducation, index, 'customQualification', value)} error={rowErrors.qualification} />}
            <ReadOnlyField label="University / Board" value={item.university} onChangeText={(value) => updateList(setEducation, index, 'university', value)} error={rowErrors.university} />
            <ReadOnlyField label="Year of Passing" value={item.year} onChangeText={(value) => updateList(setEducation, index, 'year', value.replace(/[^\d]/g, '').slice(0, 4))} error={rowErrors.year} keyboardType="number-pad" />
            <ReadOnlyField label="Percentage / CGPA" value={item.percentage} onChangeText={(value) => updateList(setEducation, index, 'percentage', value)} error={rowErrors.percentage} keyboardType="decimal-pad" />
            <ReadOnlyField label="Specialization" value={item.specialization} onChangeText={(value) => updateList(setEducation, index, 'specialization', value)} error={rowErrors.specialization} />
            {!!rowErrors.duplicate && <Text style={styles.errorText}>{rowErrors.duplicate}</Text>}
            {isEditMode && <TouchableOpacity style={styles.removeButton} onPress={() => { setEducation((current) => current.filter((_, i) => i !== index)); setDirty(true); }} accessibilityRole="button">
              <Ionicons name="trash-outline" size={18} color={colors.employeeEdit.removeText} />
              <Text style={styles.removeText}>Remove</Text>
            </TouchableOpacity>}
          </Section>
        );
      })}
      {isEditMode && <TouchableOpacity style={styles.addButton} onPress={() => { setEducation((current) => [...current, { ...EMPTY_EDUCATION }]); setDirty(true); }} accessibilityRole="button">
        <Ionicons name="add" size={20} color={colors.primary} />
        <Text style={styles.addText}>Add Another Education</Text>
      </TouchableOpacity>}
      <StepActions onBack={() => goToStep(step - 1)} onNext={saveEducation} />
    </>
  );

  const renderExperience = () => (
    <>
      {experience.map((item, index) => {
        const rowErrors = errors[`experience-${index}`] || {};
        const toDateMinDate = item.fromDate ? addDaysToDate(item.fromDate, 1) : undefined;
        const durationLabel = formatExperienceDuration(item.fromDate, item.toDate) || '0 days';
        return (
          <Section key={`experience-${index}`} title={`Experience ${index + 1}`}>
            <ReadOnlyField label="Company Name" value={item.company} onChangeText={(value) => updateList(setExperience, index, 'company', value)} error={rowErrors.company} />
            <ReadOnlyField label="Designation" value={item.designation} onChangeText={(value) => updateList(setExperience, index, 'designation', value)} error={rowErrors.designation} />
            <ReadOnlyDateField label="From Date" value={item.fromDate} onChange={(value) => updateExperienceDate(index, 'fromDate', value)} error={rowErrors.fromDate} />
            <ReadOnlyDateField label="To Date" value={item.toDate} onChange={(value) => updateExperienceDate(index, 'toDate', value)} minimumDate={toDateMinDate} error={rowErrors.toDate} />
            <ReadOnlyField label="Years of Experience" value={durationLabel} editable={false} />
            <ReadOnlyField label="Reason for Leaving" value={item.reason} onChangeText={(value) => updateList(setExperience, index, 'reason', value)} error={rowErrors.reason} />
            <ReadOnlyField label="Description" value={item.description} onChangeText={(value) => updateList(setExperience, index, 'description', value)} error={rowErrors.description} multiline />
            {isEditMode && <TouchableOpacity style={styles.removeButton} onPress={() => { setExperience((current) => current.filter((_, i) => i !== index)); setDirty(true); }} accessibilityRole="button">
              <Ionicons name="trash-outline" size={18} color={colors.employeeEdit.removeText} />
              <Text style={styles.removeText}>Remove</Text>
            </TouchableOpacity>}
          </Section>
        );
      })}
      {isEditMode && <TouchableOpacity style={styles.addButton} onPress={() => { setExperience((current) => [...current, { ...EMPTY_EXPERIENCE }]); setDirty(true); }} accessibilityRole="button">
        <Ionicons name="add" size={20} color={colors.primary} />
        <Text style={styles.addText}>Add Another Experience</Text>
      </TouchableOpacity>}
      <StepActions onBack={() => goToStep(step - 1)} onSkip={() => saveExperience({ skip: true })} onNext={() => saveExperience()} />
    </>
  );

  const renderDocumentPreviewModal = () => {
    if (!documentPreview) return null;
    const { document, file, isImage, isPdf } = documentPreview;
    const sizeText = formatFileSizeMB(document?.fileSizeMB) !== '-'
      ? formatFileSizeMB(document?.fileSizeMB)
      : formatFileSize(file?.size || document?.size);
    const downloadFromPreview = async () => {
      if (fileAction) return;
      setFileAction(`preview-download-${document.id}`);
      try {
        await shareDownloadedFile(file, 'Save or share document');
      } catch (error) {
        Alert.alert('Download failed', error?.message || 'Unable to download document.');
      } finally {
        setFileAction('');
      }
    };

    return (
      <Modal
        visible={Boolean(documentPreview)}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={closeDocumentPreview}
      >
        <View style={styles.capturePreviewOverlay}>
          <View style={styles.capturePreviewCard}>
            <View style={styles.capturePreviewHeader}>
              <View style={styles.capturePreviewTitleWrap}>
                <Text style={styles.capturePreviewTitle} numberOfLines={1}>
                  {getFriendlyDocumentLabel(document?.documentType)}
                </Text>
                <Text style={styles.capturePreviewSubtitle} numberOfLines={1}>
                  {document?.fileName || file?.filename || 'Uploaded Document'}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.capturePreviewClose}
                onPress={closeDocumentPreview}
                activeOpacity={0.78}
                accessibilityRole="button"
                accessibilityLabel="Close document preview"
              >
                <Ionicons name="close" size={21} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            <View style={styles.captureImageFrame}>
              {isImage && !!file?.uri ? (
                <Image
                  source={{ uri: file.uri }}
                  style={styles.capturePreviewImage}
                  resizeMode="contain"
                  accessibilityLabel={`${getFriendlyDocumentLabel(document?.documentType)} preview`}
                />
              ) : isPdf && !!file?.uri ? (
                <WebView
                  source={{ uri: file.uri }}
                  originWhitelist={['*']}
                  allowingReadAccessToURL={FileSystem.cacheDirectory || undefined}
                  style={styles.documentPreviewWebView}
                />
              ) : null}
            </View>

            <View style={styles.capturePreviewMetaBox}>
              <Text style={styles.selectedFileMeta}>
                {(document?.fileType || getFileExtension(document).toUpperCase() || 'FILE')} - {sizeText}
              </Text>
            </View>

            <View style={styles.capturePreviewActions}>
              <TouchableOpacity
                style={[styles.secondaryButton, styles.capturePreviewActionButton]}
                onPress={closeDocumentPreview}
                activeOpacity={0.78}
                accessibilityRole="button"
                accessibilityLabel="Close document preview"
              >
                <Text style={styles.secondaryButtonText}>Close</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryButton, styles.capturePreviewActionButton]}
                onPress={downloadFromPreview}
                disabled={Boolean(fileAction)}
                activeOpacity={0.78}
                accessibilityRole="button"
                accessibilityLabel="Download document"
              >
                {fileAction === `preview-download-${document.id}` ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <Ionicons name="download-outline" size={17} color={colors.white} />
                )}
                <Text style={styles.primaryButtonText}>Download</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    );
  };

  const renderCapturePreviewModal = () => {
    const isSignaturePreview = Boolean(signatureCapturePreview);
    const previewFile = signatureCapturePreview || capturePreviewFile;
    const closePreview = () => {
      if (isPreparingSignature) return;
      if (isSignaturePreview) setSignatureCapturePreview(null);
      else clearCapturePreviewFile();
    };

    return (
    <Modal
      visible={Boolean(previewFile)}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={closePreview}
    >
      <View style={styles.capturePreviewOverlay}>
        <View style={styles.capturePreviewCard}>
          <View style={styles.capturePreviewHeader}>
            <View style={styles.capturePreviewTitleWrap}>
              <Text style={styles.capturePreviewTitle}>Photo Preview</Text>
              <Text style={styles.capturePreviewSubtitle}>{isSignaturePreview ? 'Make sure your signature is clear and readable.' : 'Make sure the document is clear and readable.'}</Text>
            </View>
            <TouchableOpacity
              style={styles.capturePreviewClose}
              onPress={closePreview}
              disabled={isPreparingSignature}
              activeOpacity={0.78}
              accessibilityRole="button"
              accessibilityLabel={isSignaturePreview ? 'Close signature photo preview' : 'Close captured document preview'}
            >
              <Ionicons name="close" size={21} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <View style={styles.captureImageFrame}>
            {!!previewFile?.uri && (
              <Image
                source={{ uri: previewFile.uri }}
                style={styles.capturePreviewImage}
                resizeMode="contain"
                accessibilityLabel={isSignaturePreview ? 'Captured signature photo preview' : 'Captured employee document preview'}
              />
            )}
          </View>

          <View style={styles.capturePreviewMetaBox}>
            <Text style={styles.selectedFileName} numberOfLines={1}>
              {isSignaturePreview ? 'Signature Image' : getFriendlyDocumentLabel(documentType)}
            </Text>
            <Text style={styles.selectedFileMeta}>
              JPG - {formatFileSize(previewFile?.size)}
            </Text>
          </View>

          <View style={styles.capturePreviewActions}>
            <TouchableOpacity
              style={[styles.secondaryButton, styles.capturePreviewActionButton]}
              onPress={isSignaturePreview ? () => {
                setSignatureCapturePreview(null);
                setTimeout(() => handleCaptureSignaturePhoto(), 0);
              } : retakeCapturedDocumentPhoto}
              disabled={isPreparingSignature}
              activeOpacity={0.78}
              accessibilityRole="button"
              accessibilityLabel={isSignaturePreview ? 'Retake signature photo' : 'Retake document photo'}
            >
              <Ionicons name="camera-reverse-outline" size={17} color={colors.primary} />
              <Text style={styles.secondaryButtonText}>Retake</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.primaryButton, styles.capturePreviewActionButton]}
              onPress={isSignaturePreview ? useCapturedSignaturePhoto : acceptCapturedDocumentPhoto}
              disabled={isPreparingSignature}
              activeOpacity={0.78}
              accessibilityRole="button"
              accessibilityLabel={isSignaturePreview ? 'Use captured signature photo' : 'Use captured document photo'}
            >
              {isPreparingSignature && <ActivityIndicator color={colors.white} />}
              <Text style={styles.primaryButtonText}>{isPreparingSignature ? 'Preparing...' : isSignaturePreview ? 'Use Photo' : 'Upload'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
  };

  const renderDocuments = () => (
    <>
      <View style={styles.tabSwitch}>
        {['documents', 'agreements'].map((tab) => {
          const active = activeDocumentTab === tab;
          return (
            <TouchableOpacity key={tab} style={[styles.tabSwitchItem, active && styles.tabSwitchItemActive]} onPress={() => setActiveDocumentTab(tab)} accessibilityRole="button">
              <Text style={[styles.tabSwitchText, active && styles.tabSwitchTextActive]}>{tab === 'documents' ? 'Employee Documents' : 'Employee Agreements'}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {activeDocumentTab === 'documents' ? (
        <>
          <Section title="Documents Progress">
            {isLoadingChecklist && !documentChecklist.length ? (
              <View style={styles.inlineLoader}>
                <ActivityIndicator color={colors.primary} />
                <Text style={styles.helperText}>Loading document checklist...</Text>
              </View>
            ) : (
              <>
                <View style={styles.documentProgressTop}>
                  <Text style={styles.documentProgressCount}>
                    {uploadedDocumentCount}/{totalDocumentCount || 0} uploaded
                  </Text>
                  <Text style={styles.documentProgressMeta}>
                    {remainingDocumentCount ? `${remainingDocumentCount} pending` : 'All checklist items uploaded'}
                  </Text>
                </View>
                <View style={styles.documentProgressTrack} accessibilityLabel={`Document progress ${uploadedDocumentCount} of ${totalDocumentCount || 0}`}>
                  <View style={[styles.documentProgressFill, { width: `${Math.round(documentProgress * 100)}%` }]} />
                </View>
                {!!checklistError && (
                  <TouchableOpacity style={styles.inlineErrorBox} onPress={() => refreshDocuments()} accessibilityRole="button">
                    <Ionicons name="alert-circle-outline" size={16} color={colors.employeeEdit.error} />
                    <Text style={styles.inlineErrorText}>{checklistError}</Text>
                    <Text style={styles.inlineRetryText}>Retry</Text>
                  </TouchableOpacity>
                )}
              </>
            )}
          </Section>

          <Section title="Required Documents">
            {documentChecklist.length ? documentChecklist.map((item) => {
              const tone = getDocumentStatusTone(item.status, item.uploaded);
              const statusColor = tone === 'success'
                ? colors.success
                : tone === 'error'
                  ? colors.employeeEdit.error
                  : tone === 'warning'
                    ? colors.warning
                    : colors.textSecondary;
              const statusBackground = tone === 'success'
                ? colors.successBackground
                : tone === 'error'
                  ? colors.dangerBackground
                  : tone === 'warning'
                    ? colors.warningBackground
                    : colors.mutedBackground;
              const rowDisabled = !isEditMode || item.uploaded || isUploadingDocument || isValidatingDocument;

              return (
                <TouchableOpacity
                  key={item.documentType}
                  style={styles.checklistRow}
                  onPress={() => {
                    if (rowDisabled) return;
                    handleDocumentTypeChange(item.documentType);
                  }}
                  disabled={rowDisabled}
                  activeOpacity={0.82}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: rowDisabled, selected: documentType === item.documentType }}
                >
                  <View style={[styles.checklistIcon, { backgroundColor: statusBackground }]}>
                    <Ionicons
                      name={item.uploaded ? 'checkmark-circle-outline' : 'ellipse-outline'}
                      size={20}
                      color={statusColor}
                    />
                  </View>
                  <View style={styles.checklistText}>
                    <Text style={styles.checklistTitle}>{getFriendlyDocumentLabel(item.documentType)}</Text>
                    <Text style={styles.checklistMeta}>
                      {item.uploaded ? `Uploaded - ${getDocumentStatusText(item.status, item.uploaded)}` : 'Not uploaded'}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            }) : (
              <View style={styles.emptyDocumentState}>
                <Ionicons name="document-text-outline" size={22} color={colors.textSecondary} />
                <Text style={styles.emptyDocumentTitle}>No checklist available.</Text>
                <Text style={styles.emptyText}>Pull down to refresh if the checklist does not appear.</Text>
              </View>
            )}
          </Section>

          {isEditMode && (
            <Section title="Upload Document">
              <ReadOnlySelectionField
                label="Document Type"
                value={documentType}
                options={documentTypeOptions}
                onChange={handleDocumentTypeChange}
                placeholder="Select"
                disabled={isUploadingDocument || isSavingDocumentsStep || isValidatingDocument}
              />
              {!!documentType && (
                <>
                  {!selectedFile && (
                    <View style={styles.documentSourceBlock}>
                      <Text style={styles.fieldLabel}>Choose document source</Text>
                      <View style={styles.documentSourceGrid}>
                        <TouchableOpacity
                          style={[
                            styles.sourceOptionButton,
                            (isUploadingDocument || isSavingDocumentsStep || isCapturingDocument || isPreparingCapture || isValidatingDocument) && styles.inputDisabled,
                          ]}
                          onPress={() => chooseFile()}
                          disabled={isUploadingDocument || isSavingDocumentsStep || isCapturingDocument || isPreparingCapture || isValidatingDocument}
                          accessibilityRole="button"
                          accessibilityLabel="Upload document from device"
                          accessibilityState={{ disabled: isUploadingDocument || isSavingDocumentsStep || isCapturingDocument || isPreparingCapture || isValidatingDocument }}
                        >
                          <Ionicons name="cloud-upload-outline" size={20} color={colors.primary} />
                          <View style={styles.sourceOptionCopy}>
                            <Text style={styles.sourceOptionTitle}>Upload from Device</Text>
                            <Text style={styles.sourceOptionSubtitle}>PDF, JPG, JPEG or PNG</Text>
                          </View>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[
                            styles.sourceOptionButton,
                            (isUploadingDocument || isSavingDocumentsStep || isCapturingDocument || isPreparingCapture || isValidatingDocument) && styles.inputDisabled,
                          ]}
                          onPress={handleCaptureDocumentPhoto}
                          disabled={isUploadingDocument || isSavingDocumentsStep || isCapturingDocument || isPreparingCapture || isValidatingDocument}
                          accessibilityRole="button"
                          accessibilityLabel="Capture document photo"
                          accessibilityState={{ disabled: isUploadingDocument || isSavingDocumentsStep || isCapturingDocument || isPreparingCapture || isValidatingDocument, busy: isCapturingDocument || isPreparingCapture || isValidatingDocument }}
                        >
                          <Ionicons name="camera-outline" size={20} color={colors.primary} />
                          <View style={styles.sourceOptionCopy}>
                            <Text style={styles.sourceOptionTitle}>Capture Photo</Text>
                            <Text style={styles.sourceOptionSubtitle}>{isPreparingCapture ? 'Preparing photo...' : isValidatingDocument ? 'Validating...' : 'Using camera'}</Text>
                          </View>
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                  <Text style={styles.helperText}>Maximum file size: 500 KB</Text>
                  {!!selectedFile && (
                    <View style={styles.selectedFileCard}>
                      {isImageDocumentFile(selectedFile) && selectedFile.uri ? (
                        <Image
                          source={{ uri: selectedFile.uri }}
                          style={styles.selectedFileThumbnail}
                          resizeMode="cover"
                          accessibilityLabel="Selected employee document preview"
                        />
                      ) : (
                        <View style={styles.selectedFileIcon}>
                          <Ionicons name="document-attach-outline" size={18} color={colors.primary} />
                        </View>
                      )}
                      <View style={styles.selectedFileInfo}>
                        <Text style={styles.selectedFileName} numberOfLines={1}>{selectedFile.name}</Text>
                        <Text style={styles.selectedFileMeta}>
                          {getFileExtension(selectedFile).toUpperCase() || selectedFile.mimeType || 'FILE'} - {formatFileSize(selectedFile.size)}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.selectedFileRemove}
                        onPress={() => {
                          if (isUploadingDocument) return;
                          clearSelectedDocumentFile();
                          setDirty(true);
                        }}
                        disabled={isUploadingDocument}
                        accessibilityRole="button"
                        accessibilityLabel="Remove selected document file"
                        accessibilityState={{ disabled: isUploadingDocument }}
                      >
                        <Ionicons name="close" size={18} color={colors.textSecondary} />
                      </TouchableOpacity>
                    </View>
                  )}
                  {documentValidation.status !== 'idle' && !isValidationMessageDismissed && (
                    <View
                      style={[
                        styles.documentValidationBox,
                        documentValidation.status === 'valid' && styles.documentValidationSuccess,
                        documentValidation.status === 'invalid' && styles.documentValidationError,
                        documentValidation.status === 'unreadable' && styles.documentValidationError,
                        documentValidation.status === 'error' && styles.documentValidationError,
                      ]}
                      accessibilityRole="alert"
                    >
                      {['preparing', 'validating'].includes(documentValidation.status) ? (
                        <ActivityIndicator size="small" color={colors.primary} />
                      ) : (
                        <Ionicons
                          name={documentValidation.status === 'valid' ? 'checkmark-circle-outline' : 'alert-circle-outline'}
                          size={17}
                          color={documentValidation.status === 'valid' ? colors.success : colors.employeeEdit.error}
                        />
                      )}
                      <View style={styles.documentValidationCopy}>
                        <Text
                          style={[
                            styles.documentValidationTitle,
                            documentValidation.status === 'valid' && styles.documentValidationTitleSuccess,
                            ['invalid', 'unreadable', 'error'].includes(documentValidation.status) && styles.documentValidationTitleError,
                          ]}
                        >
                          {documentValidation.title || 'Document validation'}
                        </Text>
                        {!!documentValidation.message && (
                          <Text style={styles.documentValidationMessage}>{documentValidation.message}</Text>
                        )}
                        {documentValidation.status === 'error' && (
                          <TouchableOpacity
                            onPress={() => {
                              documentValidatorRef.current?.retry();
                              if (selectedFileRef.current && documentType) {
                                setTimeout(() => validateDocumentCandidate(selectedFileRef.current, documentType), 0);
                              }
                            }}
                            accessibilityRole="button"
                            accessibilityLabel="Retry document validation"
                          >
                            <Text style={styles.inlineRetryText}>Retry validation</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                      {!['preparing', 'validating'].includes(documentValidation.status) && (
                        <TouchableOpacity
                          style={styles.documentValidationDismiss}
                          onPress={() => setIsValidationMessageDismissed(true)}
                          accessibilityRole="button"
                          accessibilityLabel="Dismiss document validation message"
                        >
                          <Ionicons name="close" size={18} color={colors.textSecondary} />
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                  {!!documentError && (
                    <TouchableOpacity style={styles.inlineErrorBox} onPress={() => refreshDocuments()} accessibilityRole="button">
                      <Ionicons name="alert-circle-outline" size={16} color={colors.employeeEdit.error} />
                      <Text style={styles.inlineErrorText}>{documentError}</Text>
                      <Text style={styles.inlineRetryText}>Retry</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={[
                      styles.primaryButton,
                      (isUploadingDocument || isSavingDocumentsStep || isCapturingDocument || isPreparingCapture || isValidatingDocument || !documentType || !selectedFile || !hasValidDocumentValidation) && styles.buttonDisabled,
                    ]}
                    onPress={uploadDocument}
                    disabled={isUploadingDocument || isSavingDocumentsStep || isCapturingDocument || isPreparingCapture || isValidatingDocument || !documentType || !selectedFile || !hasValidDocumentValidation}
                    accessibilityRole="button"
                    accessibilityState={{
                      disabled: isUploadingDocument || isSavingDocumentsStep || isCapturingDocument || isPreparingCapture || isValidatingDocument || !documentType || !selectedFile || !hasValidDocumentValidation,
                      busy: isUploadingDocument,
                    }}
                  >
                    {isUploadingDocument ? (
                      <>
                        <ActivityIndicator color={colors.white} />
                        <Text style={styles.primaryButtonText}>Uploading...</Text>
                      </>
                    ) : (
                      <Text style={styles.primaryButtonText}>Upload Document</Text>
                    )}
                  </TouchableOpacity>
                </>
              )}
            </Section>
          )}
          <Section title="Uploaded Documents">
            {isLoadingDocuments && !documents.length ? (
              <View style={styles.inlineLoader}>
                <ActivityIndicator color={colors.primary} />
                <Text style={styles.helperText}>Loading uploaded documents...</Text>
              </View>
            ) : documents.length ? documents.map((document) => {
              const tone = getDocumentStatusTone(document.verificationStatus, true);
              const statusColor = tone === 'success'
                ? colors.success
                : tone === 'error'
                  ? colors.employeeEdit.error
                  : colors.warning;
              const statusBackground = tone === 'success'
                ? colors.successBackground
                : tone === 'error'
                  ? colors.dangerBackground
                  : colors.warningBackground;
              const fileSizeText = formatFileSizeMB(document.fileSizeMB) !== '-'
                ? formatFileSizeMB(document.fileSizeMB)
                : formatFileSize(document.size);
              const anyFileAction = Boolean(fileAction);

              return (
                <View key={document.id} style={styles.documentCard}>
                  <View style={styles.documentCardHeader}>
                    <View style={styles.documentInfo}>
                      <Text style={styles.rowTitle}>{getFriendlyDocumentLabel(document.documentType)}</Text>
                      <Text style={styles.rowMeta}>{document.fileName}</Text>
                    </View>
                    <View style={[styles.documentStatusBadge, { backgroundColor: statusBackground }]}>
                      <Text style={[styles.documentStatusText, { color: statusColor }]}>
                        {getDocumentStatusText(document.verificationStatus, true)}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.documentMetaGroup}>
                    <Text style={styles.rowMeta}>Type: {document.fileType || getFileExtension(document).toUpperCase() || '-'}</Text>
                    <Text style={styles.rowMeta}>Size: {fileSizeText}</Text>
                    <Text style={styles.rowMeta}>Uploaded: {formatDisplayDate(document.uploadedDate || document.uploadedAt)}</Text>
                  </View>
                  <View style={styles.rowActions}>
                    <TouchableOpacity
                      style={styles.documentActionButton}
                      onPress={() => handleDocumentAction(document, 'view')}
                      disabled={anyFileAction}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: anyFileAction, busy: fileAction === `view-${document.id}` }}
                    >
                      {fileAction === `view-${document.id}` ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name="eye-outline" size={17} color={colors.primary} />}
                      <Text style={styles.documentActionText}>View</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.documentActionButton}
                      onPress={() => handleDocumentAction(document, 'download')}
                      disabled={anyFileAction}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: anyFileAction, busy: fileAction === `download-${document.id}` }}
                    >
                      {fileAction === `download-${document.id}` ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name="download-outline" size={17} color={colors.primary} />}
                      <Text style={styles.documentActionText}>Download</Text>
                    </TouchableOpacity>
                    {isEditMode && (
                      <TouchableOpacity
                        style={[styles.documentActionButton, styles.documentActionDanger]}
                        onPress={() => confirmDeleteDocument(document)}
                        disabled={anyFileAction || isUploadingDocument}
                        accessibilityRole="button"
                        accessibilityState={{ disabled: anyFileAction || isUploadingDocument, busy: fileAction === `delete-${document.id}` }}
                      >
                        {fileAction === `delete-${document.id}` ? <ActivityIndicator size="small" color={colors.employeeEdit.removeText} /> : <Ionicons name="trash-outline" size={17} color={colors.employeeEdit.removeText} />}
                        <Text style={[styles.documentActionText, styles.documentActionDangerText]}>Delete</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            }) : (
              <View style={styles.emptyDocumentState}>
                <Ionicons name="folder-open-outline" size={22} color={colors.textSecondary} />
                <Text style={styles.emptyDocumentTitle}>No documents uploaded.</Text>
                <Text style={styles.emptyText}>
                  {isEditMode ? 'Choose a pending document type and upload the file.' : 'Uploaded documents will appear here.'}
                </Text>
              </View>
            )}
          </Section>
        </>
      ) : (
        <Section title="Employee Agreements">
          <Text style={styles.sectionDescription}>Review and sign company agreements assigned to you.</Text>

          <View style={styles.agreementCountRow}>
            <View style={styles.agreementCountChip}>
              <Text style={styles.agreementCountValue}>{pendingAgreementCount}</Text>
              <Text style={styles.agreementCountLabel}>Pending Agreements</Text>
            </View>
            <View style={styles.agreementCountChip}>
              <Text style={styles.agreementCountValue}>{signedAgreementCount}</Text>
              <Text style={styles.agreementCountLabel}>Signed Agreements</Text>
            </View>
          </View>

          {agreementLoading && !agreementTemplates.length ? (
            <View style={styles.inlineLoader}>
              <ActivityIndicator color={colors.primary} />
              <Text style={styles.helperText}>Loading agreements...</Text>
            </View>
          ) : agreementError && !agreementTemplates.length ? (
            <TouchableOpacity
              style={styles.inlineErrorBox}
              onPress={() => loadAgreementsForEmployee(employeeId)}
              accessibilityRole="button"
            >
              <Ionicons name="alert-circle-outline" size={16} color={colors.employeeEdit.error} />
              <Text style={styles.inlineErrorText}>Unable to load employee agreements.</Text>
              <Text style={styles.inlineRetryText}>Retry</Text>
            </TouchableOpacity>
          ) : !agreementTemplates.length ? (
            <View style={styles.emptyDocumentState}>
              <Ionicons name="document-text-outline" size={22} color={colors.textSecondary} />
              <Text style={styles.emptyDocumentTitle}>No employee agreements are configured.</Text>
            </View>
          ) : (
            <>
              {!!agreementError && (
                <TouchableOpacity
                  style={styles.inlineErrorBox}
                  onPress={() => loadAgreementsForEmployee(employeeId)}
                  accessibilityRole="button"
                >
                  <Ionicons name="alert-circle-outline" size={16} color={colors.employeeEdit.error} />
                  <Text style={styles.inlineErrorText}>{agreementError}</Text>
                  <Text style={styles.inlineRetryText}>Retry</Text>
                </TouchableOpacity>
              )}

              <SelectionField
                label="Agreement Type"
                value={agreementForm.agreementId}
                options={agreementOptions}
                onChange={(value) => {
                  const nextAgreement = agreements.find((item) =>
                    String(item.agreementId || item.id) === String(value)
                  ) || null;
                  setAgreementForm({
                    agreementId: value,
                    signatureName: '',
                    signedLocation: '',
                    signatureFile: null,
                  });
                  setSelectedAgreement(nextAgreement);
                }}
                placeholder="Select Agreement"
                disabled={agreementLoading || saving || isPreparingSignature}
              />

              <Field label="Agreement Name" value={agreementText(selectedAgreement?.agreementName)} editable={false} />
              <Field label="Employee ID" value={agreementText(employeeId)} editable={false} />
              <Field label="Agreement Code" value={agreementText(selectedAgreement?.agreementCode)} editable={false} />
              <View style={styles.agreementStatusRow}>
                <Field label="Status" value={agreementText(selectedAgreement?.status)} editable={false} />
                {!!selectedAgreement && (
                  <View style={[
                    styles.documentStatusBadge,
                    { backgroundColor: isAgreementSigned(selectedAgreement) ? colors.successBackground : colors.warningBackground },
                  ]}>
                    <Text style={[
                      styles.documentStatusText,
                      { color: isAgreementSigned(selectedAgreement) ? colors.success : colors.warning },
                    ]}>
                      {isAgreementSigned(selectedAgreement) ? 'Signed' : 'Pending'}
                    </Text>
                  </View>
                )}
              </View>

              <ReadOnlyField
                label="Signature Name *"
                value={agreementForm.signatureName}
                editable={Boolean(selectedAgreement) && !isAgreementSigned(selectedAgreement) && !saving}
                onChangeText={(value) => {
                  setAgreementForm((current) => ({ ...current, signatureName: value }));
                  setDirty(true);
                }}
              />
              <ReadOnlyField
                label="Signed Location *"
                value={agreementForm.signedLocation}
                editable={Boolean(selectedAgreement) && !isAgreementSigned(selectedAgreement) && !saving}
                onChangeText={(value) => {
                  setAgreementForm((current) => ({ ...current, signedLocation: value }));
                  setDirty(true);
                }}
              />

              <TouchableOpacity
                style={[
                  styles.fileButton,
                  (!isEditMode || !selectedAgreement || isAgreementSigned(selectedAgreement) || saving || isPreparingSignature) && styles.inputDisabled,
                ]}
                onPress={() => chooseFile({ signature: true })}
                disabled={!isEditMode || !selectedAgreement || isAgreementSigned(selectedAgreement) || saving || isPreparingSignature}
                accessibilityRole="button"
                accessibilityState={{ disabled: !isEditMode || !selectedAgreement || isAgreementSigned(selectedAgreement) || saving || isPreparingSignature }}
              >
                <Ionicons name="image-outline" size={20} color={colors.primary} />
                <Text style={styles.fileButtonText}>Choose Signature Image</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.fileButton,
                  (!isEditMode || !selectedAgreement || isAgreementSigned(selectedAgreement) || saving || isPreparingSignature) && styles.inputDisabled,
                ]}
                onPress={handleCaptureSignaturePhoto}
                disabled={!isEditMode || !selectedAgreement || isAgreementSigned(selectedAgreement) || saving || isPreparingSignature}
                accessibilityRole="button"
                accessibilityLabel="Capture signature photo"
                accessibilityState={{ disabled: !isEditMode || !selectedAgreement || isAgreementSigned(selectedAgreement) || saving || isPreparingSignature }}
              >
                <Ionicons name="camera-outline" size={20} color={colors.primary} />
                <Text style={styles.fileButtonText}>Capture Signature Photo</Text>
              </TouchableOpacity>
              <Text style={styles.helperText}>PNG, JPG or JPEG. Maximum file size: 500KB.</Text>
              {!!agreementForm.signatureFile && (
                <View style={styles.selectedFileCard}>
                  {agreementForm.signatureFile.uri ? (
                    <Image source={{ uri: agreementForm.signatureFile.uri }} style={styles.selectedFileThumbnail} resizeMode="cover" accessibilityLabel="Selected signature image" />
                  ) : (
                    <View style={styles.selectedFileIcon}>
                      <Ionicons name="image-outline" size={18} color={colors.primary} />
                    </View>
                  )}
                  <View style={styles.selectedFileInfo}>
                    <Text style={styles.selectedFileName} numberOfLines={1}>{agreementForm.signatureFile.name}</Text>
                    <Text style={styles.selectedFileMeta}>
                      {getFileExtension(agreementForm.signatureFile).toUpperCase() || agreementForm.signatureFile.mimeType || 'IMAGE'} - {formatFileSize(agreementForm.signatureFile.size)}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.selectedFileRemove}
                    onPress={() => {
                      setAgreementForm((current) => ({ ...current, signatureFile: null }));
                      setDirty(true);
                    }}
                    disabled={saving || isPreparingSignature}
                    accessibilityRole="button"
                    accessibilityLabel="Remove signature image"
                  >
                    <Ionicons name="close" size={18} color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>
              )}

              <View style={styles.agreementActionGrid}>
                {[
                  { type: 'view', label: 'View Agreement', icon: 'eye-outline', disabled: !selectedAgreement },
                  { type: 'signed', label: 'View Signed', icon: 'document-text-outline', disabled: !selectedAgreement || !isAgreementSigned(selectedAgreement) },
                  { type: 'download', label: 'Download Signed', icon: 'download-outline', disabled: !selectedAgreement || !isAgreementSigned(selectedAgreement) },
                ].map((action) => {
                  const actionKey = `${action.type}-${getAgreementDisplayId(selectedAgreement || {})}`;
                  const isBusy = fileAction === actionKey;
                  const disabled = action.disabled || Boolean(fileAction) || saving;
                  return (
                    <TouchableOpacity
                      key={action.type}
                      style={[styles.agreementActionButton, disabled && styles.secondaryButtonDisabled]}
                      onPress={() => handleAgreementAction(selectedAgreement, action.type)}
                      disabled={disabled}
                      accessibilityRole="button"
                      accessibilityState={{ disabled, busy: isBusy }}
                    >
                      {isBusy ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name={action.icon} size={17} color={colors.primary} />}
                      <Text style={styles.documentActionText}>{action.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                style={[
                  styles.primaryButton,
                  (
                    saving ||
                    isPreparingSignature ||
                    !isEditMode ||
                    !selectedAgreement ||
                    isAgreementSigned(selectedAgreement) ||
                    !agreementForm.signatureName.trim() ||
                    !agreementForm.signedLocation.trim() ||
                    !agreementForm.signatureFile
                  ) && styles.buttonDisabled,
                ]}
                onPress={submitAgreement}
                disabled={
                  saving ||
                  isPreparingSignature ||
                  !isEditMode ||
                  !selectedAgreement ||
                  isAgreementSigned(selectedAgreement) ||
                  !agreementForm.signatureName.trim() ||
                  !agreementForm.signedLocation.trim() ||
                  !agreementForm.signatureFile
                }
                accessibilityRole="button"
                accessibilityState={{
                  disabled:
                    saving ||
                    isPreparingSignature ||
                    !isEditMode ||
                    !selectedAgreement ||
                    isAgreementSigned(selectedAgreement) ||
                    !agreementForm.signatureName.trim() ||
                    !agreementForm.signedLocation.trim() ||
                    !agreementForm.signatureFile,
                  busy: saving,
                }}
              >
                {saving ? (
                  <>
                    <ActivityIndicator color={colors.white} />
                    <Text style={styles.primaryButtonText}>Submitting...</Text>
                  </>
                ) : (
                  <Text style={styles.primaryButtonText}>Submit Agreement</Text>
                )}
              </TouchableOpacity>
            </>
          )}
        </Section>
      )}
      <StepActions
        onBack={() => goToStep(step - 1)}
        onNext={continueFromDocuments}
        nextLabel="Next"
        loading={isSavingDocumentsStep}
        disabled={isUploadingDocument || saving}
      />
    </>
  );

  const ReviewRow = ({ label, value, sensitive = false }) => (
    <View style={styles.reviewRow}>
      <Text style={styles.reviewLabel}>{label}</Text>
      <Text style={[styles.reviewValue, sensitive && styles.maskedText, !isEditMode && styles.readOnlyValue]}>{valueText(value)}</Text>
    </View>
  );

  const renderReview = () => (
    <>
      <Section title="Personal Information">
        <ReviewRow label="Employee ID" value={personal.employeeId} />
        <ReviewRow label="Full Name" value={`${personal.firstName} ${personal.middleName} ${personal.lastName}`.replace(/\s+/g, ' ').trim()} />
        <ReviewRow label="Date of Birth" value={formatDisplayDate(personal.dob)} />
        <ReviewRow label="Gender" value={personal.gender} />
        <ReviewRow label="Marital Status" value={personal.maritalStatus} />
        <ReviewRow label="Phone Number" value={personal.phone} />
        <ReviewRow label="Email" value={personal.email} />
        <ReviewRow label="Aadhaar Number" value={maskLastFour(personal.aadhaar)} sensitive />
        <ReviewRow label="PAN Number" value={maskPan(personal.pan)} sensitive />
        <ReviewRow label="Department" value={personal.department} />
        <ReviewRow label="Designation" value={personal.designation} />
        <ReviewRow label="Date of Joining" value={formatDisplayDate(personal.joiningDate)} />
        <ReviewRow label="Blood Group" value={personal.bloodGroup} />
        <ReviewRow label="Address" value={`${personal.houseNo}, ${personal.street}, ${personal.city}, ${personal.district}, ${personal.state}, ${personal.country} - ${personal.pincode}`} />
        {isEditMode && <TouchableOpacity style={styles.editStepButton} onPress={() => goToStep(0)}><Text style={styles.addText}>Edit Personal Information</Text></TouchableOpacity>}
      </Section>
      <Section title="Bank Information">
        <ReviewRow label="Customer ID" value={bank.customerId} />
        <ReviewRow label="Bank Name" value={bank.bankName === 'Others' ? bank.manualBank : bank.bankName} />
        <ReviewRow label="Account Holder Name" value={bank.accountHolder} />
        <ReviewRow label="Account Number" value={maskLastFour(bank.accountNumber)} sensitive />
        <ReviewRow label="IFSC Code" value={bank.ifsc} />
        <ReviewRow label="Branch Name" value={bank.branch} />
        <ReviewRow label="UAN Number" value={maskLastFour(bank.uan)} sensitive />
        <ReviewRow label="PF Account Number" value={maskLastFour(bank.pf)} sensitive />
        {isEditMode && <TouchableOpacity style={styles.editStepButton} onPress={() => goToStep(1)}><Text style={styles.addText}>Edit Bank Information</Text></TouchableOpacity>}
      </Section>
      <Section title="Education">
        {educationPayload(education, employeeId).length ? educationPayload(education, employeeId).map((item, index) => (
          <View key={`${item.Degree}-${index}`} style={styles.reviewMiniCard}>
            <ReviewRow label="Qualification" value={item.Degree} />
            <ReviewRow label="Institution" value={item.UniversityBoard} />
            <ReviewRow label="Year" value={item.YearOfPassing} />
            <ReviewRow label="Percentage/CGPA" value={item.PercentageCGPA} />
            <ReviewRow label="Specialization" value={item.Specialization} />
          </View>
        )) : <Text style={styles.emptyText}>No education details.</Text>}
        {isEditMode && <TouchableOpacity style={styles.editStepButton} onPress={() => goToStep(2)}><Text style={styles.addText}>Edit Education</Text></TouchableOpacity>}
      </Section>
      <Section title="Experience">
        {experiencePayload(experience, employeeId).length ? experiencePayload(experience, employeeId).map((item, index) => (
          <View key={`${item.CompanyName}-${index}`} style={styles.reviewMiniCard}>
            <ReviewRow label="Company" value={item.CompanyName} />
            <ReviewRow label="Designation" value={item.Designation} />
            <ReviewRow label="From Date" value={formatDisplayDate(item.FromDate)} />
            <ReviewRow label="To Date" value={formatDisplayDate(item.ToDate)} />
            <ReviewRow label="Experience Duration" value={formatExperienceDuration(item.FromDate, item.ToDate) || `${item.Years} years`} />
            <ReviewRow label="Reason for Leaving" value={item.ReasonForLeaving} />
            <ReviewRow label="Description" value={item.Description} />
          </View>
        )) : <Text style={styles.emptyText}>No experience details.</Text>}
        {isEditMode && <TouchableOpacity style={styles.editStepButton} onPress={() => goToStep(3)}><Text style={styles.addText}>Edit Experience</Text></TouchableOpacity>}
      </Section>
      <Section title="Uploaded Documents">
        {documents.length ? documents.map((item) => (
          <View key={item.id} style={styles.reviewRow}>
            <Text style={styles.reviewLabel}>{item.documentType}</Text>
            <TouchableOpacity onPress={() => handleDocumentAction(item, 'view')}><Text style={styles.addText}>{item.fileName}</Text></TouchableOpacity>
          </View>
        )) : <Text style={styles.emptyText}>No uploaded documents.</Text>}
        {isEditMode && <TouchableOpacity style={styles.editStepButton} onPress={() => goToStep(4)}><Text style={styles.addText}>Edit Documents</Text></TouchableOpacity>}
      </Section>
      {!!agreements.length && (
        <Section title="Employee Agreements">
          {agreements.map((item) => <ReviewRow key={item.id} label={item.agreementName} value={item.status} />)}
        </Section>
      )}
      <StepActions onBack={() => goToStep(step - 1)} onNext={finishReview} nextLabel="Finish" />
    </>
  );

  const renderStep = () => {
    if (step === 0) return renderPersonal();
    if (step === 1) return renderBank();
    if (step === 2) return renderEducation();
    if (step === 3) return renderExperience();
    if (step === 4) return renderDocuments();
    return renderReview();
  };

  if (loading) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.helperText}>Loading your employee profile...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {step === 4 && isEditMode && <DocumentValidationWebView ref={documentValidatorRef} />}
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingBottom: sizes.floatingTabHeight + insets.bottom + spacing.xxxl * 3 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'none'}
        automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
        onScroll={(event) => {
          scrollOffsetRef.current = event.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        <View style={styles.headerBlock}>
          <View style={styles.titleRow}>
            <View style={styles.titleTextWrap}>
              <Text style={styles.screenTitle}>Add Employee Details</Text>
              <Text style={styles.screenSubtitle}>
                {isEditMode ? 'Edit and save your employee profile details.' : 'Review your employee profile details.'}
              </Text>
            </View>
            <TouchableOpacity
              style={[styles.editModeButton, isEditMode && styles.editModeButtonActive]}
              onPress={isEditMode ? exitEditMode : enterEditMode}
              activeOpacity={0.82}
              accessibilityRole="button"
              accessibilityLabel={isEditMode ? 'Done editing employee details' : 'Edit employee details'}
            >
              <Ionicons name={isEditMode ? 'checkmark' : 'create-outline'} size={18} color={isEditMode ? colors.white : colors.primary} />
              <Text style={[styles.editModeButtonText, isEditMode && styles.editModeButtonTextActive]}>
                {isEditMode ? 'Done' : 'Edit'}
              </Text>
            </TouchableOpacity>
          </View>
          {!isEditMode && (
            <View style={styles.readOnlyBanner}>
              <Ionicons name="lock-closed-outline" size={16} color={colors.primary} />
              <Text style={styles.readOnlyBannerText}>Tap Edit to update your details.</Text>
            </View>
          )}
        </View>

        <Stepper
          step={step}
          maxStep={isEditMode ? maxStep : STEPS.length - 1}
          onStepPress={goToStep}
          completedStepIndexes={completedStepIndexes}
          showCompletion={isEditMode}
        />

        {!!apiError && (
          <View style={styles.messageBoxError}>
            <Text style={styles.messageTextError}>{apiError}</Text>
            <TouchableOpacity onPress={() => loadAll()}><Text style={styles.addText}>Retry</Text></TouchableOpacity>
          </View>
        )}
        {!!success && (
          <View style={styles.messageBoxSuccess} accessibilityRole="alert">
            <Ionicons name="checkmark-circle" size={18} color={colors.employeeEdit.success} />
            <Text style={styles.messageTextSuccess}>{success}</Text>
          </View>
        )}

        {renderStep()}
      </ScrollView>
      {renderCapturePreviewModal()}
      {renderDocumentPreviewModal()}
      <Modal visible={finishSuccessVisible} transparent animationType="fade" accessibilityViewIsModal>
        <View style={styles.successOverlay}>
          <View style={styles.successModal} accessibilityRole="alert">
            <View style={styles.successIcon}>
              <Ionicons name="checkmark" size={32} color={colors.white} />
            </View>
            <Text style={styles.successTitle}>Employee details submitted successfully.</Text>
            {/* <Text style={styles.successSubtitle}>Your employee profile has been updated.</Text> */}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.employeeEdit.background,
  },
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    backgroundColor: colors.employeeEdit.background,
  },
  content: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    padding: spacing.screen,
    gap: spacing.sectionGap,
  },
  headerBlock: {
    gap: spacing.sm,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.lg,
  },
  titleTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: spacing.sm,
  },
  screenTitle: {
    color: colors.textPrimary,
    fontSize: fontSizes.dashboardTitle,
    fontWeight: fontWeights.extraBold,
  },
  screenSubtitle: {
    color: colors.textSecondary,
    fontSize: fontSizes.body,
    lineHeight: lineHeights.body,
    fontWeight: fontWeights.medium,
  },
  editModeButton: {
    minHeight: sizes.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.employeeEdit.border,
    backgroundColor: colors.employeeEdit.surface,
    paddingHorizontal: spacing.lg,
  },
  editModeButtonActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  editModeButtonText: {
    color: colors.primary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.extraBold,
  },
  editModeButtonTextActive: {
    color: colors.white,
  },
  readOnlyBanner: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.employeeEdit.border,
    backgroundColor: colors.employeeEdit.secondaryAction,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  readOnlyBannerText: {
    flex: 1,
    minWidth: 0,
    color: colors.textSecondary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.semibold,
  },
  stepperCard: {
    padding: spacing.lg,
    borderRadius: radii.compactCard,
    backgroundColor: colors.employeeEdit.surface,
    borderWidth: 1,
    borderColor: colors.employeeEdit.border,
    ...shadows.subtle,
  },
  stepperTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.lg,
    paddingHorizontal: spacing.sm,
  },
  stepTitle: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: fontSizes.headerTitle,
    fontWeight: fontWeights.extraBold,
  },
  stepCount: {
    color: colors.primary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.extraBold,
  },
  numberStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: spacing.lg,
    paddingBottom: spacing.xs,
  },
  stepItemWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  stepItem: {
    width: 86,
    minHeight: 70,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radii.xl,
    paddingHorizontal: spacing.sm,
  },
  stepItemCurrent: {
    backgroundColor: colors.employeeEdit.stepActiveBackground,
  },
  stepItemLocked: {
    opacity: 0.62,
  },
  stepCircle: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.employeeEdit.stepPending,
    borderWidth: 1,
    borderColor: colors.employeeEdit.stepConnector,
  },
  stepCircleDone: {
    backgroundColor: colors.employeeEdit.stepCompleted,
    borderColor: colors.employeeEdit.stepCompleted,
  },
  stepCircleCurrent: {
    backgroundColor: colors.employeeEdit.stepActive,
    borderColor: colors.employeeEdit.stepActive,
  },
  stepCircleText: {
    color: colors.textSecondary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.extraBold,
  },
  stepCircleTextCurrent: {
    color: colors.white,
  },
  stepLabel: {
    color: colors.textSecondary,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.bold,
    textAlign: 'center',
  },
  stepLabelCurrent: {
    color: colors.primary,
    fontWeight: fontWeights.extraBold,
  },
  stepConnector: {
    width: 22,
    height: 3,
    borderRadius: radii.pill,
    backgroundColor: colors.employeeEdit.stepConnector,
  },
  stepConnectorDone: {
    backgroundColor: colors.employeeEdit.stepCompleted,
  },
  section: {
    padding: spacing.xxl,
    borderRadius: radii.compactCard,
    backgroundColor: colors.employeeEdit.surface,
    borderWidth: 1,
    borderColor: colors.employeeEdit.border,
    ...shadows.subtle,
  },
  sectionTitle: {
    color: colors.textPrimary,
    fontSize: fontSizes.headerTitle,
    fontWeight: fontWeights.extraBold,
    marginBottom: spacing.lg,
  },
  sectionDescription: {
    color: colors.textSecondary,
    fontSize: fontSizes.base,
    lineHeight: 19,
    fontWeight: fontWeights.medium,
  },
  sectionBody: {
    gap: spacing.md,
  },
  fieldWrap: {
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  label: {
    color: colors.textSecondary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.extraBold,
  },
  input: {
    minHeight: sizes.inputHeight,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.employeeEdit.inputBorder,
    backgroundColor: colors.employeeEdit.inputBackground,
    paddingHorizontal: spacing.xxl,
    color: colors.textPrimary,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.semibold,
  },
  multilineInput: {
    minHeight: 96,
    textAlignVertical: 'top',
    paddingTop: spacing.lg,
  },
  inputError: {
    borderColor: colors.employeeEdit.error,
  },
  inputDisabled: {
    backgroundColor: colors.mutedBackground,
    color: colors.textSecondary,
  },
  readOnlyValue: {
    color: colors.textSecondary,
  },
  readOnlyControl: {
    backgroundColor: colors.mutedBackground,
  },
  dateInput: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dateText: {
    color: colors.textPrimary,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.semibold,
  },
  dateModalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.overlay,
    padding: spacing.md,
  },
  datePickerCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.employeeEdit.border,
    backgroundColor: colors.employeeEdit.surface,
    padding: spacing.lg,
    ...shadows.modal,
  },
  datePickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  datePickerTitleRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  datePickerIconBadge: {
    width: 38,
    height: 38,
    borderRadius: radii.lg,
    backgroundColor: colors.employeeEdit.secondaryAction,
    alignItems: 'center',
    justifyContent: 'center',
  },
  datePickerTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  datePickerTitle: {
    color: colors.textPrimary,
    fontSize: fontSizes.headerTitle,
    fontWeight: fontWeights.extraBold,
  },
  datePickerSubtitle: {
    marginTop: 2,
    color: colors.primary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.semibold,
  },
  datePickerWheelWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.employeeEdit.inputBorder,
    backgroundColor: colors.employeeEdit.inputBackground,
    overflow: 'hidden',
  },
  datePickerWheel: {
    height: 196,
  },
  datePickerActions: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.md,
  },
  datePickerCancelButton: {
    flex: 1,
    minHeight: sizes.buttonHeightSmall,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.employeeEdit.border,
    backgroundColor: colors.employeeEdit.secondaryAction,
    alignItems: 'center',
    justifyContent: 'center',
  },
  datePickerDoneButton: {
    flex: 1,
    minHeight: sizes.buttonHeightSmall,
    borderRadius: radii.xl,
    backgroundColor: colors.employeeEdit.primaryAction,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.primary,
  },
  datePickerCancelText: {
    color: colors.primary,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.bold,
  },
  datePickerDoneText: {
    color: colors.white,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.extraBold,
  },
  placeholderText: {
    color: colors.placeholder,
  },
  optionsBox: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.employeeEdit.inputBorder,
    backgroundColor: colors.employeeEdit.inputBackground,
    padding: spacing.md,
  },
  optionChip: {
    minHeight: 38,
    justifyContent: 'center',
    borderRadius: radii.pill,
    paddingHorizontal: spacing.xl,
    backgroundColor: colors.employeeEdit.optionBackground,
    borderWidth: 1,
    borderColor: colors.employeeEdit.border,
  },
  optionChipActive: {
    backgroundColor: colors.employeeEdit.optionActiveBackground,
    borderColor: colors.primary,
  },
  optionChipDisabled: {
    opacity: 0.82,
  },
  optionText: {
    color: colors.textSecondary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.semibold,
  },
  optionTextActive: {
    color: colors.textPrimary,
    fontWeight: fontWeights.extraBold,
  },
  selectField: {
    minHeight: sizes.inputHeight,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.employeeEdit.inputBorder,
    backgroundColor: colors.employeeEdit.selectionBackground,
    paddingHorizontal: spacing.xxl,
  },
  selectFieldText: {
    flex: 1,
    minWidth: 0,
    color: colors.textPrimary,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.semibold,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.overlay,
  },
  modalKeyboardAvoider: {
    flex: 1,
  },
  selectorModal: {
    maxHeight: '82%',
    padding: spacing.xxl,
    borderTopLeftRadius: radii.card,
    borderTopRightRadius: radii.card,
    backgroundColor: colors.employeeEdit.surface,
  },
  selectorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.lg,
    marginBottom: spacing.lg,
  },
  selectorTitle: {
    color: colors.textPrimary,
    fontSize: fontSizes.headerTitle,
    fontWeight: fontWeights.extraBold,
  },
  selectorSubtitle: {
    marginTop: spacing.xs,
    color: colors.textSecondary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.medium,
  },
  modalClose: {
    width: sizes.minTouchTarget,
    height: sizes.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.employeeEdit.secondaryAction,
  },
  selectorSearch: {
    minHeight: sizes.inputHeightSmall,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.employeeEdit.inputBorder,
    backgroundColor: colors.employeeEdit.inputBackground,
    marginBottom: spacing.lg,
  },
  selectorSearchInput: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.semibold,
  },
  selectorList: {
    flexShrink: 1,
    marginHorizontal: -spacing.md,
  },
  selectorListContent: {
    paddingBottom: spacing.xxl,
  },
  selectorGroup: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
    color: colors.primary,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.extraBold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  selectorRow: {
    minHeight: sizes.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderRadius: radii.lg,
  },
  selectorRowActive: {
    backgroundColor: colors.employeeEdit.optionActiveBackground,
  },
  selectorRowDisabled: {
    opacity: 0.55,
  },
  selectorTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  selectorRowText: {
    color: colors.textPrimary,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.semibold,
  },
  selectorRowTextActive: {
    color: colors.primary,
    fontWeight: fontWeights.extraBold,
  },
  selectorRowHelper: {
    marginTop: spacing.xs,
    color: colors.textSecondary,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.medium,
  },
  errorText: {
    color: colors.employeeEdit.error,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.semibold,
  },
  helperText: {
    color: colors.textSecondary,
    fontSize: fontSizes.base,
    lineHeight: 19,
  },
  inlineLoader: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  inlineErrorBox: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    backgroundColor: colors.dangerBackground,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  inlineErrorText: {
    flex: 1,
    minWidth: 0,
    color: colors.employeeEdit.error,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.semibold,
  },
  inlineRetryText: {
    color: colors.primary,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.extraBold,
  },
  inlineLoadingRow: {
    minHeight: sizes.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  actions: {
    gap: spacing.lg,
  },
  secondaryActionRow: {
    flexDirection: 'row',
    gap: spacing.lg,
  },
  primaryButton: {
    minHeight: sizes.buttonHeight,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radii.xl,
    backgroundColor: colors.employeeEdit.primaryAction,
    paddingHorizontal: spacing.xxl,
  },
  primaryButtonText: {
    color: colors.white,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.extraBold,
  },
  secondaryButton: {
    flex: 1,
    minHeight: sizes.buttonHeight,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radii.xl,
    backgroundColor: colors.employeeEdit.secondaryAction,
    borderWidth: 1,
    borderColor: colors.employeeEdit.border,
    paddingHorizontal: spacing.xxl,
  },
  secondaryButtonDisabled: {
    opacity: 0.58,
  },
  secondaryButtonText: {
    color: colors.primary,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.extraBold,
  },
  buttonDisabled: {
    backgroundColor: colors.disabled,
  },
  addButton: {
    minHeight: sizes.buttonHeight,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radii.xl,
    backgroundColor: colors.employeeEdit.secondaryAction,
    borderWidth: 1,
    borderColor: colors.employeeEdit.border,
  },
  addText: {
    color: colors.primary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.extraBold,
  },
  removeButton: {
    minHeight: sizes.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radii.xl,
    backgroundColor: colors.dangerBackground,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    marginTop: spacing.md,
  },
  removeText: {
    color: colors.employeeEdit.removeText,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.extraBold,
  },
  tabSwitch: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radii.xl,
    backgroundColor: colors.employeeEdit.secondaryAction,
  },
  tabSwitchItem: {
    flex: 1,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.lg,
  },
  tabSwitchItemActive: {
    backgroundColor: colors.employeeEdit.surface,
    borderWidth: 1,
    borderColor: colors.employeeEdit.border,
  },
  tabSwitchText: {
    color: colors.textSecondary,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.bold,
    textAlign: 'center',
  },
  tabSwitchTextActive: {
    color: colors.primary,
  },
  fileButton: {
    minHeight: sizes.buttonHeight,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radii.xl,
    paddingHorizontal: spacing.xxl,
    backgroundColor: colors.employeeEdit.inputBackground,
    borderWidth: 1,
    borderColor: colors.employeeEdit.inputBorder,
  },
  fileButtonText: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.semibold,
  },
  documentSourceBlock: {
    gap: spacing.sm,
  },
  documentSourceGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  sourceOptionButton: {
    flex: 1,
    minWidth: 190,
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.employeeEdit.inputBorder,
    backgroundColor: colors.employeeEdit.inputBackground,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  sourceOptionCopy: {
    flex: 1,
    minWidth: 0,
  },
  sourceOptionTitle: {
    color: colors.textPrimary,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.extraBold,
  },
  sourceOptionSubtitle: {
    marginTop: spacing.xs,
    color: colors.textSecondary,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.medium,
  },
  documentProgressTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  documentProgressCount: {
    color: colors.textPrimary,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.extraBold,
  },
  documentProgressMeta: {
    flexShrink: 1,
    color: colors.textSecondary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.semibold,
    textAlign: 'right',
  },
  documentProgressTrack: {
    height: 8,
    overflow: 'hidden',
    borderRadius: radii.pill,
    backgroundColor: colors.mutedBackground,
  },
  documentProgressFill: {
    height: '100%',
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
  },
  checklistRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.employeeEdit.border,
    backgroundColor: colors.employeeEdit.inputBackground,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  checklistIcon: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
  },
  checklistText: {
    flex: 1,
    minWidth: 0,
  },
  checklistTitle: {
    color: colors.textPrimary,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.extraBold,
  },
  checklistMeta: {
    marginTop: spacing.xs,
    color: colors.textSecondary,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.semibold,
  },
  selectedFileCard: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.employeeEdit.border,
    backgroundColor: colors.employeeEdit.reviewSurface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  selectedFileIcon: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.employeeEdit.secondaryAction,
  },
  selectedFileThumbnail: {
    width: 44,
    height: 44,
    borderRadius: radii.md,
    backgroundColor: colors.employeeEdit.secondaryAction,
  },
  selectedFileInfo: {
    flex: 1,
    minWidth: 0,
  },
  selectedFileName: {
    color: colors.textPrimary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.extraBold,
  },
  selectedFileMeta: {
    marginTop: spacing.xs,
    color: colors.textSecondary,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.medium,
  },
  selectedFileRemove: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.employeeEdit.secondaryAction,
  },
  documentValidationBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.employeeEdit.border,
    backgroundColor: colors.employeeEdit.reviewSurface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  documentValidationSuccess: {
    borderColor: colors.success,
    backgroundColor: colors.successBackground,
  },
  documentValidationError: {
    borderColor: colors.employeeEdit.error,
    backgroundColor: colors.dangerBackground,
  },
  documentValidationCopy: {
    flex: 1,
    minWidth: 0,
  },
  documentValidationDismiss: {
    width: sizes.minTouchTarget,
    height: sizes.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  documentValidationTitle: {
    color: colors.textPrimary,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.extraBold,
  },
  documentValidationTitleSuccess: {
    color: colors.success,
  },
  documentValidationTitleError: {
    color: colors.employeeEdit.error,
  },
  documentValidationMessage: {
    marginTop: spacing.xs,
    color: colors.textSecondary,
    fontSize: fontSizes.sm,
    lineHeight: 17,
    fontWeight: fontWeights.medium,
  },
  documentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    paddingVertical: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.employeeEdit.border,
  },
  documentInfo: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    color: colors.textPrimary,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.extraBold,
  },
  rowMeta: {
    marginTop: spacing.xs,
    color: colors.textSecondary,
    fontSize: fontSizes.base,
    lineHeight: 18,
  },
  rowActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  documentCard: {
    gap: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.employeeEdit.border,
    backgroundColor: colors.employeeEdit.inputBackground,
    padding: spacing.lg,
  },
  documentCardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  documentStatusBadge: {
    flexShrink: 0,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  documentStatusText: {
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.extraBold,
  },
  documentMetaGroup: {
    gap: spacing.xs,
  },
  documentActionButton: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    borderRadius: radii.pill,
    backgroundColor: colors.employeeEdit.secondaryAction,
    paddingHorizontal: spacing.md,
  },
  documentActionText: {
    color: colors.primary,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.extraBold,
  },
  documentActionDanger: {
    backgroundColor: colors.dangerBackground,
  },
  documentActionDangerText: {
    color: colors.employeeEdit.removeText,
  },
  agreementCountRow: {
    flexDirection: 'row',
    gap: spacing.md,
    flexWrap: 'wrap',
  },
  agreementCountChip: {
    flexGrow: 1,
    minWidth: 134,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.employeeEdit.border,
    backgroundColor: colors.employeeEdit.secondaryAction,
    padding: spacing.lg,
  },
  agreementCountValue: {
    color: colors.primary,
    fontSize: fontSizes.headerTitle,
    fontWeight: fontWeights.extraBold,
  },
  agreementCountLabel: {
    marginTop: spacing.xs,
    color: colors.textSecondary,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.bold,
  },
  agreementStatusRow: {
    gap: spacing.sm,
  },
  agreementActionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  agreementActionButton: {
    minHeight: sizes.minTouchTarget,
    flexGrow: 1,
    flexBasis: 150,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    borderRadius: radii.pill,
    backgroundColor: colors.employeeEdit.secondaryAction,
    paddingHorizontal: spacing.md,
  },
  iconAction: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.employeeEdit.secondaryAction,
  },
  iconActionDanger: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.dangerBackground,
  },
  emptyText: {
    color: colors.textSecondary,
    fontSize: fontSizes.body,
    lineHeight: lineHeights.body,
  },
  emptyDocumentState: {
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.employeeEdit.border,
    backgroundColor: colors.employeeEdit.reviewSurface,
    padding: spacing.xxl,
  },
  emptyDocumentTitle: {
    color: colors.textPrimary,
    fontSize: fontSizes.body,
    fontWeight: fontWeights.extraBold,
    textAlign: 'center',
  },
  reviewRow: {
    gap: spacing.xs,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.employeeEdit.border,
  },
  reviewLabel: {
    color: colors.textSecondary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.semibold,
  },
  reviewValue: {
    color: colors.textPrimary,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.extraBold,
    lineHeight: 19,
  },
  maskedText: {
    color: colors.employeeEdit.maskedText,
  },
  reviewMiniCard: {
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.employeeEdit.border,
    padding: spacing.lg,
    marginBottom: spacing.lg,
    backgroundColor: colors.employeeEdit.reviewSurface,
  },
  editStepButton: {
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.employeeEdit.secondaryAction,
    marginTop: spacing.lg,
  },
  messageBoxError: {
    padding: spacing.lg,
    borderRadius: radii.lg,
    backgroundColor: colors.dangerBackground,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
  },
  messageTextError: {
    color: colors.employeeEdit.error,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.semibold,
  },
  messageBoxSuccess: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radii.lg,
    backgroundColor: colors.employeeEdit.successBannerBackground,
    borderWidth: 1,
    borderColor: colors.employeeEdit.success,
  },
  messageTextSuccess: {
    color: colors.employeeEdit.success,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.semibold,
  },
  successOverlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.screen,
    backgroundColor: colors.overlay,
  },
  capturePreviewOverlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.screen,
    backgroundColor: colors.overlay,
  },
  capturePreviewCard: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '88%',
    gap: spacing.md,
    borderRadius: radii.card,
    backgroundColor: colors.employeeEdit.surface,
    padding: spacing.lg,
    ...shadows.modal,
  },
  capturePreviewHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.lg,
  },
  capturePreviewTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  capturePreviewTitle: {
    color: colors.textPrimary,
    fontSize: fontSizes.headerTitle,
    fontWeight: fontWeights.extraBold,
  },
  capturePreviewSubtitle: {
    marginTop: spacing.xs,
    color: colors.textSecondary,
    fontSize: fontSizes.base,
    lineHeight: 18,
    fontWeight: fontWeights.medium,
  },
  capturePreviewClose: {
    width: sizes.minTouchTarget,
    height: sizes.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.employeeEdit.secondaryAction,
  },
  captureImageFrame: {
    height: 340,
    flexShrink: 1,
    overflow: 'hidden',
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.employeeEdit.border,
    backgroundColor: colors.white,
  },
  capturePreviewImage: {
    width: '100%',
    height: '100%',
  },
  documentPreviewWebView: {
    flex: 1,
    backgroundColor: colors.white,
  },
  capturePreviewMetaBox: {
    gap: spacing.xs,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.employeeEdit.border,
    backgroundColor: colors.employeeEdit.reviewSurface,
    padding: spacing.lg,
  },
  capturePreviewActions: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  capturePreviewActionButton: {
    flex: 1,
  },
  successModal: {
    width: '100%',
    maxWidth: 340,
    alignItems: 'center',
    padding: spacing.xxxl * 2,
    borderRadius: radii.card,
    backgroundColor: colors.employeeEdit.successModalBackground,
    ...shadows.modal,
  },
  successIcon: {
    width: 62,
    height: 62,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.employeeEdit.success,
    marginBottom: spacing.xxl,
  },
  successTitle: {
    color: colors.textPrimary,
    fontSize: fontSizes.headerTitle,
    fontWeight: fontWeights.extraBold,
    textAlign: 'center',
  },
  successSubtitle: {
    marginTop: spacing.md,
    color: colors.textSecondary,
    fontSize: fontSizes.body,
    lineHeight: lineHeights.body,
    fontWeight: fontWeights.medium,
    textAlign: 'center',
  },
});
