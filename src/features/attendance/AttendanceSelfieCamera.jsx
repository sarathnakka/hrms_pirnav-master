import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image, Linking, Modal, Platform, StatusBar, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CommonResolutions, useCameraDevice, useCameraPermission, usePhotoOutput } from 'react-native-vision-camera';
import { Camera as FaceDetectorCamera } from 'react-native-vision-camera-face-detector';

import { colors, fontSizes, fontWeights, radii, shadows, sizes, spacing } from '../../theme';
import { createBlinkState, REQUIRED_BLINKS } from './attendanceBlinkDetection';
import { FACE_RESULT_STALE_MS } from './attendanceFaceAlignment';
import {
  AUTO_CAPTURE_PHASE,
  captureAndHandOff,
  createAutoCaptureAttempt,
  invalidateAutoCaptureAttempt,
  markAutoCaptureCompleted,
  markAutoCaptureFailed,
  markAutoCaptureProcessing,
  processAutoCaptureSample,
  promoteQueuedAutoCapture,
  setAutoCaptureCameraReady,
} from './attendanceAutoCapture';
import { prepareAttendanceSelfie, removeAttendanceSelfie } from './attendanceSelfieUtils';
import { createCaptureWatchdog } from './attendanceCaptureWatchdog';

const INITIAL_ALIGNMENT = { ready: false, stableFrames: 0, position: null, detectedAt: 0, message: 'Position your face inside the frame.' };
const CAPTURE_STAGE = {
  ALIGNING: 'aligning',
  CAPTURING: 'capturing',
  CAPTURE_DELAYED: 'capture-delayed',
  PROCESSING: 'processing',
  ERROR: 'error',
};
const CAPTURE_DELAY_MESSAGE_MS = 5000;
const CAPTURE_TIMEOUT_MS = 15000;
const StableFaceDetectorCamera = React.memo(FaceDetectorCamera);

function devCaptureLog(event, attempt, details = {}) {
  console.log('[Attendance Auto Capture]', {
    platform: Platform.OS,
    event,
    mode: attempt?.mode || 'unknown',
    attemptId: attempt?.id || null,
    phase: attempt?.phase || 'none',
    ...details,
  });
}

function devCaptureTiming(stage, attempt, details = {}) {
  const startedAt = attempt?.timingStartedAt || Date.now();
  console.info('[Attendance Biometric Timing]', {
    platform: Platform.OS,
    mode: attempt?.mode || 'unknown',
    stage,
    elapsedMs: Math.max(0, Date.now() - startedAt),
    attemptId: attempt?.id || null,
    ...details,
  });
}

function getPhotoUri(photo) {
  if (!photo?.filePath) return '';
  return photo.filePath.startsWith('file://') ? photo.filePath : `file://${photo.filePath}`;
}

export default function AttendanceSelfieCamera({ visible, type, mode = 'verification', onCancel, onConfirm, onBiometricCapture }) {
  const captureLockRef = useRef(false);
  const handedOffRef = useRef(false);
  const sessionRef = useRef(0);
  const selfieRef = useRef(null);
  const guideFrameRef = useRef(null);
  const guideAreaLayoutRef = useRef(null);
  const alignmentRef = useRef(INITIAL_ALIGNMENT);
  const blinkRef = useRef(createBlinkState());
  const lastFaceResultAtRef = useRef(0);
  const captureBiometricRef = useRef(null);
  const isManualRef = useRef(mode === 'manual');
  const attemptRef = useRef(null);
  const attemptSequenceRef = useRef(0);
  const mountedRef = useRef(true);
  const visibleRef = useRef(visible);
  const queueWatchdogRef = useRef(null);
  const captureWatchdogRef = useRef(null);
  const attemptModeRef = useRef('checkin');

  const device = useCameraDevice('front');
  const { hasPermission, canRequestPermission, requestPermission } = useCameraPermission();
  const photoOutput = usePhotoOutput({
    targetResolution: CommonResolutions.FHD_4_3,
    containerFormat: 'jpeg',
    quality: 0.84,
    qualityPrioritization: 'balanced',
  });
  const cameraOutputs = useMemo(() => [photoOutput], [photoOutput]);

  const [appState, setAppState] = useState(AppState.currentState);
  const [isCameraReady, setIsCameraReady] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [selfie, setSelfie] = useState(null);
  const [error, setError] = useState('');
  const [initializationError, setInitializationError] = useState('');
  const [alignmentMessage, setAlignmentMessage] = useState(INITIAL_ALIGNMENT.message);
  const [isFaceReady, setIsFaceReady] = useState(false);
  const [blinkCount, setBlinkCount] = useState(0);
  const [captureStage, setCaptureStage] = useState(CAPTURE_STAGE.ALIGNING);
  const [guideAreaLayout, setGuideAreaLayout] = useState(null);

  const isManual = mode === 'manual';
  const isRegistration = mode === 'registration';
  const attemptMode = isRegistration ? 'registration' : type === 'checkout' ? 'checkout' : 'checkin';
  const title = isRegistration ? 'Face setup' : type === 'checkout' ? 'Check-Out verification' : 'Check-In verification';
  const isActive = visible && hasPermission && appState === 'active' && !selfie;
  isManualRef.current = isManual;
  visibleRef.current = visible;
  attemptModeRef.current = attemptMode;

  const resetDetection = useCallback((message = INITIAL_ALIGNMENT.message) => {
    alignmentRef.current = { ...INITIAL_ALIGNMENT, message };
    blinkRef.current = createBlinkState();
    lastFaceResultAtRef.current = 0;
    setIsFaceReady(false);
    setBlinkCount(0);
    setAlignmentMessage(message);
    setCaptureStage(CAPTURE_STAGE.ALIGNING);
  }, []);

  useEffect(() => { selfieRef.current = selfie; }, [selfie]);
  useEffect(() => () => {
    mountedRef.current = false;
    clearTimeout(queueWatchdogRef.current);
    captureWatchdogRef.current?.cancel();
    captureWatchdogRef.current = null;
    invalidateAutoCaptureAttempt(attemptRef.current);
  }, []);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      setAppState(nextState);
      if (nextState !== 'active') {
        clearTimeout(queueWatchdogRef.current);
        captureWatchdogRef.current?.cancel();
        captureWatchdogRef.current = null;
        if (!handedOffRef.current) {
          sessionRef.current += 1;
          invalidateAutoCaptureAttempt(attemptRef.current);
          captureLockRef.current = false;
          setIsCameraReady(false);
          resetDetection();
        }
        return;
      }

      if (visibleRef.current && attemptRef.current?.phase === AUTO_CAPTURE_PHASE.INVALIDATED) {
        attemptRef.current = createAutoCaptureAttempt({
          id: ++attemptSequenceRef.current,
          sessionId: sessionRef.current,
          mode: attemptModeRef.current,
        });
        handedOffRef.current = false;
        resetDetection();
        devCaptureLog('attempt-resumed', attemptRef.current, {
          cameraReady: false,
          mounted: mountedRef.current,
          captureLock: false,
        });
      }
    });
    return () => subscription.remove();
  }, [resetDetection]);
  useEffect(() => {
    if (!visible) {
      clearTimeout(queueWatchdogRef.current);
      captureWatchdogRef.current?.cancel();
      captureWatchdogRef.current = null;
      invalidateAutoCaptureAttempt(attemptRef.current);
      return;
    }
    sessionRef.current += 1;
    attemptRef.current = createAutoCaptureAttempt({
      id: ++attemptSequenceRef.current,
      sessionId: sessionRef.current,
      mode: attemptMode,
    });
    captureLockRef.current = false;
    clearTimeout(queueWatchdogRef.current);
    handedOffRef.current = false;
    setIsCameraReady(false);
    setIsCapturing(false);
    setIsProcessing(false);
    setError('');
    setInitializationError('');
    resetDetection();
    devCaptureLog('attempt-created', attemptRef.current, {
      mounted: mountedRef.current,
      cameraReady: false,
      captureLock: false,
    });
  }, [attemptMode, resetDetection, visible]);
  useEffect(() => {
    if (!visible || isManual || !isActive) return undefined;
    const timer = setInterval(() => {
      if (
        attemptRef.current?.phase === AUTO_CAPTURE_PHASE.DETECTING &&
        lastFaceResultAtRef.current &&
        Date.now() - lastFaceResultAtRef.current > FACE_RESULT_STALE_MS &&
        !captureLockRef.current
      ) resetDetection();
    }, 250);
    return () => clearInterval(timer);
  }, [isActive, isManual, resetDetection, visible]);
  useEffect(() => () => {
    sessionRef.current += 1;
    if (!handedOffRef.current && selfieRef.current) removeAttendanceSelfie(selfieRef.current);
  }, []);

  const close = useCallback(async () => {
    if (isProcessing) return;
    sessionRef.current += 1;
    clearTimeout(queueWatchdogRef.current);
    captureWatchdogRef.current?.cancel();
    captureWatchdogRef.current = null;
    invalidateAutoCaptureAttempt(attemptRef.current);
    const pending = selfieRef.current;
    selfieRef.current = null;
    setSelfie(null);
    resetDetection();
    await removeAttendanceSelfie(pending);
    onCancel();
  }, [isProcessing, onCancel, resetDetection]);

  const capturePhoto = useCallback(async (onNativePhotoSettled) => {
    const attempt = attemptRef.current;
    const captureStartedAt = Date.now();
    devCaptureTiming('capture-start', attempt);
    devCaptureLog('take-photo-start', attempt, {
      cameraReady: attempt?.cameraReady === true,
      mounted: mountedRef.current,
      captureLock: captureLockRef.current,
    });
    let photo;
    try {
      photo = await photoOutput.capturePhotoToFile(
        { flashMode: 'off', enableShutterSound: false },
        {}
      );
      devCaptureLog('take-photo-resolved', attempt, {
        containerFormat: photo?.containerFormat || null,
        width: photo?.width || null,
        height: photo?.height || null,
        orientation: photo?.orientation || null,
        isMirrored: photo?.isMirrored ?? null,
        hasFilePath: Boolean(photo?.filePath),
      });
      devCaptureTiming('capture-end', attempt, { durationMs: Date.now() - captureStartedAt });
      onNativePhotoSettled?.();
    } catch (error) {
      onNativePhotoSettled?.();
      console.log('[Attendance Auto Capture Error]', {
        platform: Platform.OS,
        stage: 'take-photo',
        mode: attempt?.mode || 'unknown',
        attemptId: attempt?.id || null,
        message: error?.message || 'unknown',
      });
      devCaptureLog('take-photo-rejected', attempt, { message: error?.message || 'unknown' });
      throw error;
    }
    const rawUri = getPhotoUri(photo);
    if (!rawUri) throw new Error('The captured selfie could not be prepared.');
    const preparationStartedAt = Date.now();
    devCaptureTiming('selfie-preparation-start', attempt);
    let sourceUri = rawUri;
    let manipulatedUri = '';
    const isNonJpeg = (photo?.containerFormat && photo.containerFormat !== 'jpeg') || /\.hei[cf]$/i.test(rawUri);
    if (Platform.OS === 'ios' || isNonJpeg) {
      try {
        devCaptureLog('jpeg-normalization-start', attempt, { isNonJpeg });
        const manipulated = await ImageManipulator.manipulateAsync(
          rawUri,
          [],
          { compress: 0.84, format: ImageManipulator.SaveFormat.JPEG }
        );
        if (manipulated?.uri) {
          manipulatedUri = manipulated.uri;
          sourceUri = manipulated.uri;
          devCaptureLog('jpeg-normalization-done', attempt, {
            width: manipulated?.width || null,
            height: manipulated?.height || null,
          });
        }
      } catch (manipulationError) {
        console.log('[Attendance Auto Capture Error]', {
          platform: Platform.OS,
          stage: 'jpeg-normalization',
          mode: attempt?.mode || 'unknown',
          attemptId: attempt?.id || null,
          isNonJpeg,
          message: manipulationError?.message || 'unknown',
        });
        if (isNonJpeg) {
          throw manipulationError;
        }
      }
    }
    let prepared;
    try {
      prepared = await prepareAttendanceSelfie({ uri: sourceUri }, type);
    } finally {
      if (manipulatedUri && manipulatedUri !== prepared?.uri) {
        FileSystem.deleteAsync(manipulatedUri, { idempotent: true }).catch(() => undefined);
      }
      if (rawUri && rawUri !== prepared?.uri && rawUri !== manipulatedUri) {
        FileSystem.deleteAsync(rawUri, { idempotent: true }).catch(() => undefined);
      }
    }
    devCaptureLog('selfie-prepared', attempt);
    devCaptureTiming('selfie-preparation-end', attempt, {
      durationMs: Date.now() - preparationStartedAt,
      selfieBytes: Number(prepared?.size || 0),
    });
    return prepared;
  }, [photoOutput, type]);

  const captureBiometric = useCallback(async () => {
    const attempt = attemptRef.current;
    let rejectionReason = '';
    if (!attempt) rejectionReason = 'missing-attempt';
    else if (!mountedRef.current || !visibleRef.current || !attempt.mounted) rejectionReason = 'not-mounted';
    else if (attempt.sessionId !== sessionRef.current) rejectionReason = 'stale-session';
    else if (attempt.phase !== AUTO_CAPTURE_PHASE.CAPTURING) rejectionReason = `phase-${attempt.phase}`;
    else if (!attempt.cameraReady) rejectionReason = 'camera-not-ready';
    else if (!captureLockRef.current) rejectionReason = 'capture-not-claimed';
    else if (handedOffRef.current) rejectionReason = 'already-handed-off';

    if (rejectionReason) {
      devCaptureLog('capture-trigger-rejected', attempt, {
        reason: rejectionReason,
        cameraReady: attempt?.cameraReady === true,
        mounted: mountedRef.current,
        captureLock: captureLockRef.current,
      });
      return;
    }

    const activeSession = sessionRef.current;
    setIsCapturing(true);
    setCaptureStage(CAPTURE_STAGE.CAPTURING);
    setAlignmentMessage('Capturing selfie...');
    setError('');
    devCaptureLog('capture-phase-entered', attempt, {
      cameraReady: true,
      mounted: mountedRef.current,
      captureLock: true,
    });
    let captureTimedOut = false;
    let rejectCaptureTimeout;
    const timeoutWork = new Promise((_, reject) => { rejectCaptureTimeout = reject; });
    const captureWatchdog = createCaptureWatchdog({
      attemptId: attempt.id,
      delayedMs: CAPTURE_DELAY_MESSAGE_MS,
      timeoutMs: CAPTURE_TIMEOUT_MS,
      onDelayed: () => {
        if (
          captureLockRef.current &&
          activeSession === sessionRef.current &&
          attemptRef.current === attempt &&
          attempt.phase === AUTO_CAPTURE_PHASE.CAPTURING
        ) {
          setCaptureStage(CAPTURE_STAGE.CAPTURE_DELAYED);
          setAlignmentMessage('Still capturing...');
          devCaptureLog('capture-delayed', attempt);
        }
      },
      onTimeout: () => {
        if (attemptRef.current !== attempt || attempt.phase !== AUTO_CAPTURE_PHASE.CAPTURING) return;
        captureTimedOut = true;
        const timeoutError = new Error('Selfie capture timed out.');
        timeoutError.code = 'CAPTURE_TIMEOUT';
        rejectCaptureTimeout(timeoutError);
      },
    });
    captureWatchdogRef.current = captureWatchdog;
    const stopCaptureWatchdog = () => {
      captureWatchdog.stop();
      if (captureWatchdogRef.current === captureWatchdog) captureWatchdogRef.current = null;
    };

    try {
      const photoWork = capturePhoto(stopCaptureWatchdog)
        .then(async (prepared) => {
          if (captureTimedOut) {
            await removeAttendanceSelfie(prepared);
            devCaptureLog('late-capture-cleaned', attempt);
            return null;
          }
          return prepared;
        })
        .catch((error) => {
          if (captureTimedOut) {
            devCaptureLog('late-capture-rejected', attempt, { message: error?.message || 'unknown' });
            return null;
          }
          throw error;
        });
      let prepared;
      try {
        prepared = await Promise.race([photoWork, timeoutWork]);
      } finally {
        stopCaptureWatchdog();
      }
      if (!prepared) return;

      const outcome = await captureAndHandOff({
        capturePhoto: async () => prepared,
        isCurrent: () => (
          mountedRef.current &&
          visibleRef.current &&
          activeSession === sessionRef.current &&
          attemptRef.current === attempt &&
          attempt.phase === AUTO_CAPTURE_PHASE.CAPTURING
        ),
        onStale: removeAttendanceSelfie,
        onCaptured: async (prepared) => {
          markAutoCaptureProcessing(attempt);
          selfieRef.current = prepared;
          setIsProcessing(true);
          setCaptureStage(CAPTURE_STAGE.PROCESSING);
          setAlignmentMessage(isRegistration ? 'Saving face profile...' : 'Verifying your face...');
          handedOffRef.current = true;
          devCaptureLog('parent-callback-start', attempt);
          try {
            const result = await onBiometricCapture?.({
              selfie: prepared,
              blinkCount: blinkRef.current.blinkCount,
              attemptId: attempt.id,
              blinkCompletedAt: attempt.timingStartedAt,
            });
            devCaptureLog('parent-callback-resolved', attempt, { success: result?.success === true });
            return result;
          } catch (error) {
            devCaptureLog('parent-callback-rejected', attempt, { message: error?.message || 'unknown' });
            throw error;
          }
        },
      });

      if (outcome.status === 'stale') {
        devCaptureLog('capture-outcome-stale', attempt);
        return;
      }
      if (outcome.status === 'success') {
        markAutoCaptureCompleted(attempt);
        devCaptureLog('capture-outcome-success', attempt);
        return;
      }

      handedOffRef.current = false;
      selfieRef.current = null;
      await removeAttendanceSelfie(outcome.selfie);
      if (!mountedRef.current || !visibleRef.current) return;
      setIsFaceReady(false);
      markAutoCaptureFailed(attempt);
      setCaptureStage(CAPTURE_STAGE.ERROR);
      setAlignmentMessage('Selfie verification needs another try.');
      setError(outcome.result?.message || 'Face verification failed. Please try again.');
      devCaptureLog('capture-outcome-failed', attempt, {
        status: outcome.result?.status || null,
        code: outcome.result?.code || null,
        message: outcome.result?.message || 'unknown',
      });
    } catch (captureError) {
      handedOffRef.current = false;
      const pending = selfieRef.current;
      selfieRef.current = null;
      await removeAttendanceSelfie(pending);
      if (!mountedRef.current || !visibleRef.current) return;
      setIsFaceReady(false);
      markAutoCaptureFailed(attempt);
      setCaptureStage(CAPTURE_STAGE.ERROR);
      setAlignmentMessage('Selfie capture needs another try.');
      setError(captureError?.code === 'CAPTURE_TIMEOUT'
        ? 'Selfie capture took too long. Please retry.'
        : "Couldn't capture your selfie. Please try again.");
      console.log('[Attendance Auto Capture Error]', {
        platform: Platform.OS,
        stage: 'capture-biometric',
        mode,
        attemptId: attempt?.id || null,
        code: captureError?.code || null,
        message: captureError?.message || 'unknown',
      });
    } finally {
      stopCaptureWatchdog();
      captureLockRef.current = false;
      if (mountedRef.current) {
        setIsCapturing(false);
        setIsProcessing(false);
      }
    }
  }, [capturePhoto, isRegistration, mode, onBiometricCapture]);

  captureBiometricRef.current = captureBiometric;

  const handleFacesDetected = useCallback((faces) => {
    if (!mountedRef.current || !visibleRef.current) return;
    if (isManualRef.current || !guideFrameRef.current) return;
    const attempt = attemptRef.current;
    if (
      captureLockRef.current ||
      handedOffRef.current ||
      !attempt ||
      attempt.phase !== AUTO_CAPTURE_PHASE.DETECTING
    ) return;
    try {
      const timestamp = Date.now();
      lastFaceResultAtRef.current = timestamp;
      const result = processAutoCaptureSample({
        attempt,
        currentSessionId: sessionRef.current,
        alignmentState: alignmentRef.current,
        blinkState: blinkRef.current,
        faces,
        guideFrame: guideFrameRef.current,
        timestamp,
      });
      if (result.ignored) return;
      const { alignment, blink, completedThisFrame, claim, previousBlinkCount } = result;
      alignmentRef.current = alignment;
      blinkRef.current = blink;
      setIsFaceReady((value) => value === alignment.ready ? value : alignment.ready);
      setBlinkCount((value) => value === blink.blinkCount ? value : blink.blinkCount);
      const message = alignment.ready ? blink.instruction : alignment.message;
      setAlignmentMessage((value) => value === message ? value : message);
      if (previousBlinkCount !== blink.blinkCount || completedThisFrame) {
        devCaptureLog('blink-transition', attempt, {
          previousBlinkCount,
          nextBlinkCount: blink.blinkCount,
          completedThisFrame,
          alignmentReady: alignment.ready,
          cameraReady: attempt.cameraReady,
          mounted: mountedRef.current,
          captureLock: captureLockRef.current,
        });
      }
      if (!completedThisFrame) return;

      attempt.timingStartedAt = timestamp;
      devCaptureTiming('blink-complete', attempt);

      devCaptureLog('auto-capture-claim', attempt, {
        claimed: claim.claimed,
        queued: claim.queued,
        reason: claim.reason,
        cameraReady: attempt.cameraReady,
        mounted: mountedRef.current,
        captureLock: captureLockRef.current,
      });
      if (!claim.claimed) return;

      captureLockRef.current = true;
      setCaptureStage(CAPTURE_STAGE.CAPTURING);
      setAlignmentMessage('Capturing selfie...');
      if (claim.queued) {
        clearTimeout(queueWatchdogRef.current);
        queueWatchdogRef.current = setTimeout(() => {
          if (attemptRef.current !== attempt || attempt.phase !== AUTO_CAPTURE_PHASE.CAPTURE_QUEUED) return;
          markAutoCaptureFailed(attempt);
          captureLockRef.current = false;
          if (!mountedRef.current || !visibleRef.current) return;
          setIsFaceReady(false);
          setCaptureStage(CAPTURE_STAGE.ERROR);
          setAlignmentMessage('Camera is not ready.');
          setError('The camera did not become ready. Please retry.');
          devCaptureLog('queued-capture-timeout', attempt, { reason: 'camera-start-timeout' });
        }, CAPTURE_TIMEOUT_MS);
      } else {
        setTimeout(() => captureBiometricRef.current?.(), 0);
      }
    } catch (faceProcessingError) {
      console.log('[Attendance Auto Capture Error]', {
        platform: Platform.OS,
        stage: 'onFacesDetected',
        mode: attempt?.mode || 'unknown',
        attemptId: attempt?.id || null,
        message: faceProcessingError?.message || 'unknown',
      });
    }
  }, []);

  const handleCameraStarted = useCallback(() => {
    if (!mountedRef.current || !visibleRef.current) return;
    setInitializationError('');
    setIsCameraReady(true);
    const attempt = attemptRef.current;
    setAutoCaptureCameraReady(attempt, true);
    devCaptureLog('camera-started', attempt, {
      cameraReady: true,
      mounted: mountedRef.current,
      captureLock: captureLockRef.current,
      hasDevice: Boolean(device),
    });
    const promotion = promoteQueuedAutoCapture(attempt, sessionRef.current);
    if (promotion.promoted) {
      clearTimeout(queueWatchdogRef.current);
      devCaptureLog('queued-capture-promoted', attempt, { reason: promotion.reason });
      setTimeout(() => captureBiometricRef.current?.(), 0);
    }
  }, [device]);

  const handleCameraError = useCallback((cameraError) => {
    if (!mountedRef.current) return;
    setIsCameraReady(false);
    setAutoCaptureCameraReady(attemptRef.current, false);
    const message = cameraError?.message || 'Unable to initialize the front camera.';
    console.log('[Attendance Auto Capture Error]', {
      platform: Platform.OS,
      stage: 'camera-error',
      mode: attemptRef.current?.mode || 'unknown',
      attemptId: attemptRef.current?.id || null,
      message,
    });
    setInitializationError(message);
  }, []);

  const retryBiometric = useCallback(() => {
    if (captureLockRef.current) return;
    clearTimeout(queueWatchdogRef.current);
    captureWatchdogRef.current?.cancel();
    captureWatchdogRef.current = null;
    invalidateAutoCaptureAttempt(attemptRef.current);
    sessionRef.current += 1;
    const attempt = createAutoCaptureAttempt({
      id: ++attemptSequenceRef.current,
      sessionId: sessionRef.current,
      mode: attemptMode,
    });
    setAutoCaptureCameraReady(attempt, isCameraReady);
    attemptRef.current = attempt;
    handedOffRef.current = false;
    setError('');
    resetDetection();
    devCaptureLog('attempt-retried', attempt, {
      cameraReady: attempt.cameraReady,
      mounted: mountedRef.current,
      captureLock: false,
    });
  }, [attemptMode, isCameraReady, resetDetection]);

  const captureManual = useCallback(async () => {
    if (!isCameraReady || captureLockRef.current) return;
    captureLockRef.current = true;
    setIsCapturing(true);
    setError('');
    try {
      const prepared = await capturePhoto();
      selfieRef.current = prepared;
      setSelfie(prepared);
    } catch (captureError) {
      setError("Couldn't capture your selfie. Please try again.");
      if (__DEV__) console.warn('[Attendance Manual Capture]', { message: captureError?.message });
    } finally {
      captureLockRef.current = false;
      setIsCapturing(false);
    }
  }, [capturePhoto, isCameraReady]);

  const retake = useCallback(async () => {
    if (captureLockRef.current) return;
    const previous = selfieRef.current;
    selfieRef.current = null;
    setSelfie(null);
    setError('');
    resetDetection();
    await removeAttendanceSelfie(previous);
  }, [resetDetection]);
  const confirmManual = useCallback(() => {
    if (!selfieRef.current || captureLockRef.current || handedOffRef.current) return;
    handedOffRef.current = true;
    onConfirm?.(selfieRef.current);
  }, [onConfirm]);
  const handleCameraLayout = useCallback((event) => {
    if (guideAreaLayoutRef.current) return;
    const { width, height } = event.nativeEvent.layout;
    const tablet = width >= 768;
    const compact = width < 360 || height < 680;
    const guideWidth = Math.min(width * (tablet ? 0.56 : 0.68), tablet ? 360 : 320);
    const maxHeight = Math.max(height * 0.56, 140);
    const guideHeight = Math.min(guideWidth / 0.74, maxHeight);
    const clampedWidth = guideHeight * 0.74;
    const verticalOffset = compact ? 16 : 24;
    guideFrameRef.current = {
      x: (width - clampedWidth) / 2,
      y: Math.max(0, (height - guideHeight) / 2 - verticalOffset),
      width: clampedWidth,
      height: guideHeight,
    };
  }, []);

  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isSmallDevice = windowWidth < 360 || windowHeight < 680;
  const isTablet = windowWidth >= 768;
  const topInset = Math.max(
    insets?.top || 0,
    Platform.OS === 'android' ? StatusBar.currentHeight || 0 : 0
  );
  const bottomInset = insets?.bottom || 0;
  const leftInset = insets?.left || 0;
  const rightInset = insets?.right || 0;
  const horizontalPadding = isSmallDevice ? spacing.lg : isTablet ? 28 : spacing.screen;
  const topBarContentHeight = isSmallDevice ? 64 : isTablet ? 84 : 78;
  const topBarVerticalPadding = isSmallDevice ? spacing.sm : spacing.md;
  const bottomPanelMinHeight = isSmallDevice ? 148 : isTablet ? 210 : 188;
  const bottomPanelVerticalPadding = isSmallDevice ? spacing.lg : spacing.xxl;

  const availableGuideWidth = guideAreaLayout?.width || Math.max(windowWidth - leftInset - rightInset, 240);
  const availableGuideHeight = guideAreaLayout?.height || Math.max(
    windowHeight - topInset - bottomInset - topBarContentHeight - bottomPanelMinHeight,
    200
  );
  const maxGuideWidth = isTablet ? 360 : 320;
  const maxGuideHeight = Math.max(availableGuideHeight - (isSmallDevice ? spacing.lg : spacing.xxl) * 2, 140);
  const targetGuideWidth = Math.min(availableGuideWidth * (isTablet ? 0.56 : 0.68), maxGuideWidth);
  const guideHeight = Math.min(targetGuideWidth / 0.74, maxGuideHeight);
  const guideWidth = guideHeight * 0.74;
  const arcRadius = Math.round(guideWidth / 2);
  const arcBorderWidth = isSmallDevice ? 4 : isTablet ? 6 : 5;

  const handleGuideAreaLayout = useCallback((event) => {
    const { x, y, width, height } = event.nativeEvent.layout;
    const nextLayout = { x, y, width, height };
    guideAreaLayoutRef.current = nextLayout;
    setGuideAreaLayout((current) => (
      current &&
      Math.abs(current.x - x) < 1 &&
      Math.abs(current.y - y) < 1 &&
      Math.abs(current.width - width) < 1 &&
      Math.abs(current.height - height) < 1
    ) ? current : nextLayout);
  }, []);

  if (guideAreaLayout) {
    guideFrameRef.current = {
      x: guideAreaLayout.x + (guideAreaLayout.width - guideWidth) / 2,
      y: guideAreaLayout.y + (guideAreaLayout.height - guideHeight) / 2,
      width: guideWidth,
      height: guideHeight,
    };
  }

  const guideColor = isFaceReady ? colors.success : colors.primaryLight;
  const instruction = isManual ? (selfie ? 'Review your selfie before submitting attendance' : 'Position your face inside the frame') : alignmentMessage;
  const topBarStyle = [
    styles.topBar,
    {
      minHeight: topBarContentHeight + topInset,
      gap: isSmallDevice ? spacing.sm : spacing.md,
      paddingTop: topInset + topBarVerticalPadding,
      paddingBottom: topBarVerticalPadding,
      paddingLeft: horizontalPadding + leftInset,
      paddingRight: horizontalPadding + rightInset,
    },
  ];
  const titleStyle = [
    styles.title,
    { fontSize: isSmallDevice ? fontSizes.headerTitle : isTablet ? 24 : fontSizes.title },
  ];
  const privacyTextStyle = [
    styles.privacyText,
    { fontSize: isSmallDevice ? fontSizes.xs : isTablet ? fontSizes.md : fontSizes.sm },
  ];
  const bottomPanelStyle = [
    styles.bottomPanel,
    {
      minHeight: bottomPanelMinHeight + bottomInset,
      gap: isSmallDevice ? spacing.sm : spacing.md,
      paddingTop: bottomPanelVerticalPadding,
      paddingBottom: bottomInset + bottomPanelVerticalPadding,
      paddingLeft: horizontalPadding + leftInset,
      paddingRight: horizontalPadding + rightInset,
    },
  ];
  const instructionStyle = [
    styles.instruction,
    { fontSize: isSmallDevice ? fontSizes.base : isTablet ? fontSizes.button : fontSizes.body },
  ];
  const blinkIndicatorSize = isSmallDevice ? 26 : isTablet ? 32 : 28;
  const captureOuterSize = isSmallDevice ? 68 : isTablet ? 84 : 76;
  const captureInnerSize = isSmallDevice ? 52 : isTablet ? 64 : 58;
  const permissionPanelStyle = [
    styles.permissionPanel,
    {
      width: isTablet ? '70%' : '88%',
      maxWidth: isTablet ? 480 : 440,
      padding: isSmallDevice ? spacing.lg : spacing.screenVertical,
      marginHorizontal: horizontalPadding,
    },
  ];

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      navigationBarTranslucent
      onShow={() => devCaptureLog('modal-shown', attemptRef.current, { visible: visibleRef.current })}
      onDismiss={() => devCaptureLog('modal-dismissed', attemptRef.current, { visible: visibleRef.current })}
      onRequestClose={close}
    >
      {visible ? <StatusBar barStyle="light-content" translucent backgroundColor="transparent" /> : null}
      <View style={styles.screen} onLayout={handleCameraLayout}>
        {visible && hasPermission && device && !initializationError && !selfie ? (
          <StableFaceDetectorCamera
            style={StyleSheet.absoluteFill}
            device={device}
            isActive={isActive}
            outputs={cameraOutputs}
            resizeMode="cover"
            mirrorMode="on"
            autoMode
            outputResolution="preview"
            performanceMode="fast"
            runClassifications
            runContours={false}
            runLandmarks={false}
            trackingEnabled={false}
            minFaceSize={0.12}
            onFacesDetected={handleFacesDetected}
            onStarted={handleCameraStarted}
            onError={handleCameraError}
          />
        ) : null}
        {selfie ? <Image source={{ uri: selfie.uri }} style={StyleSheet.absoluteFill} resizeMode="contain" /> : null}
        <View style={styles.safeArea}>
          <View style={topBarStyle}>
            <TouchableOpacity style={styles.closeButton} onPress={close} disabled={isProcessing} accessibilityRole="button" accessibilityLabel="Close face camera"><Ionicons name="close" size={24} color={colors.white} /></TouchableOpacity>
            <View style={styles.titleCopy}><Text style={titleStyle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>{title}</Text><Text style={privacyTextStyle} numberOfLines={2}>Center your face and blink twice.</Text></View>
            <View style={styles.closeButtonPlaceholder} />
          </View>
          {!hasPermission ? (
            <View style={permissionPanelStyle}>
              <Ionicons name="camera-outline" size={36} color={colors.primary} />
              <Text style={styles.permissionTitle}>Camera access required</Text>
              <Text style={styles.permissionText}>PeopleHRSync uses the front camera for secure attendance face verification.</Text>
              <TouchableOpacity style={styles.primaryButton} onPress={canRequestPermission ? requestPermission : Linking.openSettings} accessibilityRole="button"><Text style={styles.primaryButtonText}>{canRequestPermission ? 'Allow Camera' : 'Open Settings'}</Text></TouchableOpacity>
              <TouchableOpacity style={styles.secondaryButton} onPress={close} accessibilityRole="button"><Text style={styles.secondaryButtonText}>Cancel</Text></TouchableOpacity>
            </View>
          ) : !device ? (
            <View style={permissionPanelStyle}><Ionicons name="camera-outline" size={36} color={colors.primary} /><Text style={styles.permissionTitle}>Front camera unavailable</Text><Text style={styles.permissionText}>A front camera is required for face verification.</Text><TouchableOpacity style={styles.secondaryButton} onPress={close}><Text style={styles.secondaryButtonText}>Close</Text></TouchableOpacity></View>
          ) : initializationError ? (
            <View style={permissionPanelStyle}><Ionicons name="warning-outline" size={36} color={colors.warning} /><Text style={styles.permissionTitle}>Camera could not start</Text><Text style={styles.permissionText}>{initializationError}</Text><TouchableOpacity style={styles.primaryButton} onPress={() => { setInitializationError(''); resetDetection(); }}><Text style={styles.primaryButtonText}>Try Again</Text></TouchableOpacity><TouchableOpacity style={styles.secondaryButton} onPress={close}><Text style={styles.secondaryButtonText}>Close</Text></TouchableOpacity></View>
          ) : (
            <>
              <View style={styles.guideArea} onLayout={handleGuideAreaLayout} pointerEvents="none">{!selfie ? <View style={[styles.faceGuide, { width: guideWidth, height: guideHeight }]}><View style={[styles.arc, styles.arcTopLeft, { borderColor: guideColor, borderWidth: arcBorderWidth, borderTopLeftRadius: arcRadius }]} /><View style={[styles.arc, styles.arcTopRight, { borderColor: guideColor, borderWidth: arcBorderWidth, borderTopRightRadius: arcRadius }]} /><View style={[styles.arc, styles.arcBottomLeft, { borderColor: guideColor, borderWidth: arcBorderWidth, borderBottomLeftRadius: arcRadius }]} /><View style={[styles.arc, styles.arcBottomRight, { borderColor: guideColor, borderWidth: arcBorderWidth, borderBottomRightRadius: arcRadius }]} /></View> : null}</View>
              <View style={bottomPanelStyle}>
                <Text style={instructionStyle}>{instruction}</Text>
                {!isManual && !selfie ? (
                  <View style={styles.blinkProgressRow} accessibilityLabel={`${Math.min(blinkCount, REQUIRED_BLINKS)} of ${REQUIRED_BLINKS} blinks complete`}>
                    {Array.from({ length: REQUIRED_BLINKS }, (_, index) => {
                      const complete = index < blinkCount;
                      return <View key={index} style={[styles.blinkIndicator, { width: blinkIndicatorSize, height: blinkIndicatorSize }, complete && styles.blinkIndicatorComplete]}>{complete ? <Ionicons name="checkmark" size={15} color={colors.white} /> : <Text style={styles.blinkIndicatorText}>{index + 1}</Text>}</View>;
                    })}
                    <Text style={[styles.blinkProgress, isSmallDevice && { fontSize: fontSizes.md }]}>{Math.min(blinkCount, REQUIRED_BLINKS)} / {REQUIRED_BLINKS} blinks</Text>
                  </View>
                ) : null}
                {!!error && <Text style={styles.errorText}>{error}</Text>}
                {isProcessing || isCapturing ? <ActivityIndicator color={colors.white} size="large" /> : null}
                {!isManual && captureStage === CAPTURE_STAGE.ERROR ? <View style={styles.errorActions}><TouchableOpacity style={styles.retryButton} onPress={retryBiometric}><Text style={styles.retryButtonText}>Retry</Text></TouchableOpacity><TouchableOpacity style={styles.cancelTextButton} onPress={close}><Text style={styles.cancelText}>Cancel</Text></TouchableOpacity></View> : null}
                {isManual && selfie ? <View style={[styles.reviewActions, isTablet && { maxWidth: 480 }]}><TouchableOpacity style={styles.retakeButton} onPress={retake}><Text style={styles.retakeText}>Retake</Text></TouchableOpacity><TouchableOpacity style={styles.continueButton} onPress={confirmManual}><Text style={styles.continueText}>Continue</Text></TouchableOpacity></View> : isManual ? <TouchableOpacity style={[styles.captureOuter, { width: captureOuterSize, height: captureOuterSize }, (!isCameraReady || isCapturing) && styles.captureDisabled]} onPress={captureManual} disabled={!isCameraReady || isCapturing} accessibilityRole="button" accessibilityLabel="Capture attendance selfie"><View style={[styles.captureInner, { width: captureInnerSize, height: captureInnerSize }]} /></TouchableOpacity> : null}
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.black }, safeArea: { flex: 1 },
  topBar: { minHeight: 78, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.screen, paddingVertical: spacing.md, backgroundColor: 'rgba(15, 23, 42, 0.76)' },
  closeButton: { width: sizes.minTouchTarget, height: sizes.minTouchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: 'rgba(255,255,255,0.14)' }, closeButtonPlaceholder: { width: sizes.minTouchTarget },
  titleCopy: { flex: 1, minWidth: 0, alignItems: 'center' }, title: { color: colors.white, fontSize: fontSizes.title, fontWeight: fontWeights.extraBold, textAlign: 'center' }, privacyText: { marginTop: spacing.xs, color: colors.transparentWhite, fontSize: fontSizes.sm, fontWeight: fontWeights.medium, textAlign: 'center' },
  guideArea: { flex: 1, alignItems: 'center', justifyContent: 'center' }, faceGuide: { position: 'relative' }, arc: { position: 'absolute', width: '48%', height: '48%', borderWidth: 5 },
  arcTopLeft: { top: 0, left: 0, borderRightWidth: 0, borderBottomWidth: 0, borderTopLeftRadius: 180 }, arcTopRight: { top: 0, right: 0, borderLeftWidth: 0, borderBottomWidth: 0, borderTopRightRadius: 180 }, arcBottomLeft: { bottom: 0, left: 0, borderRightWidth: 0, borderTopWidth: 0, borderBottomLeftRadius: 180 }, arcBottomRight: { bottom: 0, right: 0, borderLeftWidth: 0, borderTopWidth: 0, borderBottomRightRadius: 180 },
  bottomPanel: { minHeight: 188, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.screen, paddingVertical: spacing.xxl, backgroundColor: 'rgba(15, 23, 42, 0.82)' }, instruction: { color: colors.white, fontSize: fontSizes.body, fontWeight: fontWeights.bold, textAlign: 'center' }, blinkProgressRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm }, blinkIndicator: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, borderWidth: 1.5, borderColor: colors.primaryLight, backgroundColor: 'rgba(255,255,255,0.1)' }, blinkIndicatorComplete: { borderColor: colors.success, backgroundColor: colors.success }, blinkIndicatorText: { color: colors.primaryLight, fontSize: fontSizes.sm, fontWeight: fontWeights.extraBold }, blinkProgress: { marginLeft: spacing.xs, color: colors.primaryLight, fontSize: fontSizes.base, fontWeight: fontWeights.extraBold }, errorText: { color: colors.dangerBorder, fontSize: fontSizes.base, fontWeight: fontWeights.semibold, textAlign: 'center' }, errorActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md }, retryButton: { minHeight: sizes.buttonHeight, justifyContent: 'center', paddingHorizontal: spacing.xxl, borderRadius: radii.xl, backgroundColor: colors.primary }, retryButtonText: { color: colors.white, fontSize: fontSizes.body, fontWeight: fontWeights.extraBold }, cancelTextButton: { minHeight: sizes.minTouchTarget, justifyContent: 'center', paddingHorizontal: spacing.lg }, cancelText: { color: colors.white, fontSize: fontSizes.body, fontWeight: fontWeights.bold },
  captureOuter: { width: 76, height: 76, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, borderWidth: 4, borderColor: colors.white, backgroundColor: 'rgba(255,255,255,0.25)' }, captureInner: { width: 58, height: 58, borderRadius: radii.pill, backgroundColor: colors.white }, captureDisabled: { opacity: 0.55 },
  reviewActions: { width: '100%', maxWidth: 440, flexDirection: 'row', gap: spacing.md }, retakeButton: { flex: 1, minHeight: sizes.buttonHeight, alignItems: 'center', justifyContent: 'center', borderRadius: radii.xl, borderWidth: 1, borderColor: colors.white }, retakeText: { color: colors.white, fontSize: fontSizes.body, fontWeight: fontWeights.extraBold }, continueButton: { flex: 1, minHeight: sizes.buttonHeight, alignItems: 'center', justifyContent: 'center', borderRadius: radii.xl, backgroundColor: colors.primary, ...shadows.primary }, continueText: { color: colors.white, fontSize: fontSizes.body, fontWeight: fontWeights.extraBold },
  permissionPanel: { alignSelf: 'center', width: '88%', maxWidth: 440, marginTop: 'auto', marginBottom: 'auto', alignItems: 'center', gap: spacing.lg, padding: spacing.screenVertical, borderRadius: radii.compactCard, backgroundColor: colors.white, ...shadows.modal }, permissionTitle: { color: colors.textPrimary, fontSize: fontSizes.title, fontWeight: fontWeights.extraBold, textAlign: 'center' }, permissionText: { color: colors.textSecondary, fontSize: fontSizes.body, fontWeight: fontWeights.medium, lineHeight: 21, textAlign: 'center' }, primaryButton: { width: '100%', minHeight: sizes.buttonHeight, alignItems: 'center', justifyContent: 'center', borderRadius: radii.xl, backgroundColor: colors.primary }, primaryButtonText: { color: colors.white, fontSize: fontSizes.body, fontWeight: fontWeights.extraBold }, secondaryButton: { minHeight: sizes.minTouchTarget, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xxl }, secondaryButtonText: { color: colors.primary, fontSize: fontSizes.body, fontWeight: fontWeights.extraBold },
});
