import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Linking,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, fontSizes, fontWeights, radii, shadows, sizes, spacing } from '../../theme';
import { prepareAttendanceSelfie, removeAttendanceSelfie } from './attendanceSelfieUtils';

export default function AttendanceSelfieCamera({ visible, type, onCancel, onConfirm }) {
  const cameraRef = useRef(null);
  const captureLockRef = useRef(false);
  const permissionRequestedRef = useRef(false);
  const handedOffRef = useRef(false);
  const selfieRef = useRef(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [isAvailable, setIsAvailable] = useState(null);
  const [isReady, setIsReady] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [error, setError] = useState('');
  const [initializationError, setInitializationError] = useState('');
  const [cameraKey, setCameraKey] = useState(0);
  const [selfie, setSelfie] = useState(null);
  const isCheckout = type === 'checkout';
  const title = isCheckout ? 'Check-Out Selfie' : 'Check-In Selfie';

  useEffect(() => {
    selfieRef.current = selfie;
  }, [selfie]);

  useEffect(() => {
    if (!visible) {
      selfieRef.current = null;
      setSelfie(null);
      setIsReady(false);
      setError('');
      setInitializationError('');
      permissionRequestedRef.current = false;
      return undefined;
    }

    let active = true;
    handedOffRef.current = false;
    setError('');
    setInitializationError('');
    setIsReady(false);

    // Expo SDK 54 exposes this availability probe for web and simulators only.
    // Native devices report actual failures through CameraView.onMountError.
    if (Platform.OS === 'web') {
      setIsAvailable(null);
      CameraView.isAvailableAsync()
        .then((available) => {
          if (active) setIsAvailable(available);
        })
        .catch(() => {
          if (active) setIsAvailable(false);
        });
    } else {
      setIsAvailable(true);
    }

    if (
      permission &&
      !permission.granted &&
      permission.canAskAgain &&
      !permissionRequestedRef.current
    ) {
      permissionRequestedRef.current = true;
      requestPermission().catch(() => undefined);
    }

    return () => {
      active = false;
    };
  }, [permission, requestPermission, visible]);

  useEffect(() => {
    if (!visible || !permission?.granted) return undefined;

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active' && !captureLockRef.current) {
        const currentSelfie = selfieRef.current;
        selfieRef.current = null;
        setSelfie(null);
        removeAttendanceSelfie(currentSelfie);
        onCancel();
      }
    });

    return () => subscription.remove();
  }, [onCancel, permission?.granted, visible]);

  useEffect(() => () => {
    if (!handedOffRef.current && selfieRef.current) {
      removeAttendanceSelfie(selfieRef.current);
    }
  }, []);

  const close = useCallback(async () => {
    if (isCapturing) return;
    const currentSelfie = selfieRef.current;
    selfieRef.current = null;
    setSelfie(null);
    await removeAttendanceSelfie(currentSelfie);
    onCancel();
  }, [isCapturing, onCancel]);

  const capture = useCallback(async () => {
    if (!cameraRef.current || !isReady || captureLockRef.current) return;
    captureLockRef.current = true;
    setIsCapturing(true);
    setError('');

    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.86,
        exif: false,
        base64: false,
        skipProcessing: false,
      });
      const prepared = await prepareAttendanceSelfie(photo, type);
      selfieRef.current = prepared;
      setSelfie(prepared);
    } catch (captureError) {
      setError(captureError?.message || 'Unable to capture the selfie. Please try again.');
    } finally {
      captureLockRef.current = false;
      setIsCapturing(false);
    }
  }, [isReady, type]);

  const retake = useCallback(async () => {
    if (isCapturing) return;
    const previous = selfieRef.current;
    selfieRef.current = null;
    setSelfie(null);
    setIsReady(false);
    setError('');
    await removeAttendanceSelfie(previous);
  }, [isCapturing]);

  const retryInitialization = useCallback(() => {
    setInitializationError('');
    setError('');
    setIsReady(false);
    setCameraKey((current) => current + 1);
  }, []);

  const confirm = useCallback(() => {
    if (!selfieRef.current || isCapturing || handedOffRef.current) return;
    handedOffRef.current = true;
    onConfirm(selfieRef.current);
  }, [isCapturing, onConfirm]);

  const renderPermission = () => {
    const canAskAgain = permission?.canAskAgain !== false;
    return (
      <View style={styles.permissionPanel}>
        <View style={styles.permissionIcon}>
          <Ionicons name="camera-outline" size={30} color={colors.primary} />
        </View>
        <Text style={styles.permissionTitle}>Camera access required</Text>
        <Text style={styles.permissionText}>
          PeopleHRSync uses a front-camera selfie to support attendance verification for this check-{isCheckout ? 'out' : 'in'}.
        </Text>
        {canAskAgain ? (
          <TouchableOpacity style={styles.primaryButton} onPress={requestPermission} accessibilityRole="button">
            <Text style={styles.primaryButtonText}>Allow Camera</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={styles.primaryButton} onPress={Linking.openSettings} accessibilityRole="button">
            <Text style={styles.primaryButtonText}>Open Settings</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={styles.secondaryButton} onPress={close} accessibilityRole="button">
          <Text style={styles.secondaryButtonText}>Cancel</Text>
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
      <View style={styles.screen}>
        {permission?.granted && isAvailable !== false && !initializationError && !selfie ? (
          <CameraView
            key={cameraKey}
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            facing="front"
            mirror
            mode="picture"
            mute
            onCameraReady={() => {
              setInitializationError('');
              setIsReady(true);
            }}
            onMountError={(event) => {
              setIsReady(false);
              setInitializationError(
                event?.nativeEvent?.message ||
                  event?.message ||
                  'Unable to initialize the front camera.'
              );
            }}
          />
        ) : null}

        {selfie ? (
          <Image source={{ uri: selfie.uri }} style={StyleSheet.absoluteFill} resizeMode="contain" />
        ) : null}

        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
          <View style={styles.topBar}>
            <TouchableOpacity style={styles.closeButton} onPress={close} disabled={isCapturing} accessibilityRole="button" accessibilityLabel="Close selfie camera">
              <Ionicons name="close" size={24} color={colors.white} />
            </TouchableOpacity>
            <View style={styles.titleCopy}>
              <Text style={styles.title}>{title}</Text>
              <Text style={styles.privacyText}>Used only for this attendance submission</Text>
            </View>
            <View style={styles.closeButtonPlaceholder} />
          </View>

          {!permission?.granted ? renderPermission() : isAvailable === false ? (
            <View style={styles.permissionPanel}>
              <Ionicons name="camera-outline" size={36} color={colors.primary} />
              <Text style={styles.permissionTitle}>Front camera unavailable</Text>
              <Text style={styles.permissionText}>Attendance cannot be submitted without a selfie on this device.</Text>
              <TouchableOpacity style={styles.secondaryButton} onPress={close} accessibilityRole="button">
                <Text style={styles.secondaryButtonText}>Close</Text>
              </TouchableOpacity>
            </View>
          ) : initializationError ? (
            <View style={styles.permissionPanel}>
              <Ionicons name="warning-outline" size={36} color={colors.warning} />
              <Text style={styles.permissionTitle}>Camera could not start</Text>
              <Text style={styles.permissionText}>{initializationError}</Text>
              <TouchableOpacity style={styles.primaryButton} onPress={retryInitialization} accessibilityRole="button">
                <Text style={styles.primaryButtonText}>Try Again</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.secondaryButton} onPress={close} accessibilityRole="button">
                <Text style={styles.secondaryButtonText}>Close</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <View style={styles.guideArea} pointerEvents="none">
                {!selfie ? (
                  <View style={styles.faceGuide}>
                    <View style={[styles.corner, styles.cornerTopLeft]} />
                    <View style={[styles.corner, styles.cornerTopRight]} />
                    <View style={[styles.corner, styles.cornerBottomLeft]} />
                    <View style={[styles.corner, styles.cornerBottomRight]} />
                  </View>
                ) : null}
              </View>

              <View style={styles.bottomPanel}>
                <Text style={styles.instruction}>
                  {selfie ? 'Review your selfie before submitting attendance' : 'Position your face inside the frame'}
                </Text>
                {!!error && <Text style={styles.errorText}>{error}</Text>}
                {selfie ? (
                  <View style={styles.reviewActions}>
                    <TouchableOpacity style={styles.retakeButton} onPress={retake} accessibilityRole="button">
                      <Ionicons name="camera-reverse-outline" size={20} color={colors.white} />
                      <Text style={styles.retakeText}>Retake</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.continueButton} onPress={confirm} accessibilityRole="button">
                      <Ionicons name="checkmark" size={20} color={colors.white} />
                      <Text style={styles.continueText}>Continue</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={[styles.captureOuter, (!isReady || isCapturing) && styles.captureDisabled]}
                    onPress={capture}
                    disabled={!isReady || isCapturing}
                    accessibilityRole="button"
                    accessibilityLabel="Capture attendance selfie"
                    accessibilityState={{ disabled: !isReady || isCapturing, busy: isCapturing }}
                  >
                    {isCapturing ? <ActivityIndicator color={colors.primary} /> : <View style={styles.captureInner} />}
                  </TouchableOpacity>
                )}
              </View>
            </>
          )}
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.black },
  safeArea: { flex: 1 },
  topBar: { minHeight: 78, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.screen, paddingVertical: spacing.md, backgroundColor: 'rgba(15, 23, 42, 0.72)' },
  closeButton: { width: sizes.minTouchTarget, height: sizes.minTouchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: 'rgba(255,255,255,0.14)' },
  closeButtonPlaceholder: { width: sizes.minTouchTarget },
  titleCopy: { flex: 1, minWidth: 0, alignItems: 'center' },
  title: { color: colors.white, fontSize: fontSizes.title, fontWeight: fontWeights.extraBold },
  privacyText: { marginTop: spacing.xs, color: colors.transparentWhite, fontSize: fontSizes.sm, fontWeight: fontWeights.medium, textAlign: 'center' },
  guideArea: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.screen },
  faceGuide: { width: '68%', maxWidth: 320, aspectRatio: 0.74, borderWidth: 3, borderColor: colors.white, borderRadius: 999, backgroundColor: 'transparent' },
  corner: { position: 'absolute', width: 34, height: 34, borderColor: colors.primaryLight },
  cornerTopLeft: { top: -12, left: -12, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: radii.lg },
  cornerTopRight: { top: -12, right: -12, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: radii.lg },
  cornerBottomLeft: { bottom: -12, left: -12, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: radii.lg },
  cornerBottomRight: { bottom: -12, right: -12, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: radii.lg },
  bottomPanel: { minHeight: 168, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingHorizontal: spacing.screen, paddingVertical: spacing.xxl, backgroundColor: 'rgba(15, 23, 42, 0.78)' },
  instruction: { color: colors.white, fontSize: fontSizes.body, fontWeight: fontWeights.bold, textAlign: 'center' },
  errorText: { color: colors.dangerBorder, fontSize: fontSizes.base, fontWeight: fontWeights.semibold, textAlign: 'center' },
  captureOuter: { width: 76, height: 76, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, borderWidth: 4, borderColor: colors.white, backgroundColor: 'rgba(255,255,255,0.25)' },
  captureInner: { width: 58, height: 58, borderRadius: radii.pill, backgroundColor: colors.white },
  captureDisabled: { opacity: 0.55 },
  reviewActions: { width: '100%', maxWidth: 440, flexDirection: 'row', gap: spacing.md },
  retakeButton: { flex: 1, minHeight: sizes.buttonHeight, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.white },
  retakeText: { color: colors.white, fontSize: fontSizes.body, fontWeight: fontWeights.extraBold },
  continueButton: { flex: 1, minHeight: sizes.buttonHeight, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: radii.xl, backgroundColor: colors.primary, ...shadows.primary },
  continueText: { color: colors.white, fontSize: fontSizes.body, fontWeight: fontWeights.extraBold },
  permissionPanel: { alignSelf: 'center', width: '88%', maxWidth: 440, marginTop: 'auto', marginBottom: 'auto', alignItems: 'center', gap: spacing.lg, padding: spacing.screenVertical, borderRadius: radii.compactCard, backgroundColor: colors.white, ...shadows.modal },
  permissionIcon: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primaryTintSoft },
  permissionTitle: { color: colors.textPrimary, fontSize: fontSizes.title, fontWeight: fontWeights.extraBold, textAlign: 'center' },
  permissionText: { color: colors.textSecondary, fontSize: fontSizes.body, fontWeight: fontWeights.medium, lineHeight: 21, textAlign: 'center' },
  primaryButton: { width: '100%', minHeight: sizes.buttonHeight, alignItems: 'center', justifyContent: 'center', borderRadius: radii.xl, backgroundColor: colors.primary },
  primaryButtonText: { color: colors.white, fontSize: fontSizes.body, fontWeight: fontWeights.extraBold },
  secondaryButton: { minHeight: sizes.minTouchTarget, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xxl },
  secondaryButtonText: { color: colors.primary, fontSize: fontSizes.body, fontWeight: fontWeights.extraBold },
});
