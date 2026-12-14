import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  useWindowDimensions,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Animated,
  Easing,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ROUTES } from '../../../app/navigation/routeNames';
import BackgroundGrid from '../../../shared/components/BackgroundGrid';
import LogoHeader from '../../../shared/components/LogoHeader';
import { colors, fontSizes, fontWeights, radii, shadows, sizes, spacing } from '../../../theme';
import { useAuth } from '../AuthContext';
import { ACCOUNT_TYPES } from '../accountTypes';
import { loginWithResolvedAccountType } from '../authApi';
import {
  claimLoginAttempt,
  invalidateLoginAttempt,
  releaseLoginAttempt,
} from '../loginAttempt';
import {
  clearRememberedCredentials,
  getRememberedCredentials,
  saveRememberedCredentials,
} from '../authStorage';

export default function LoginScreen({ navigation }) {
  const { login } = useAuth();
  const { width } = useWindowDimensions();
  const isSmallDevice = width < 360;
  const isTablet = width >= 768;
  const cardWidth = Math.min(width - 32, isTablet ? 520 : 440);
  const cardPadding = isSmallDevice ? 18 : isTablet ? 32 : 24;

  // Animation Refs
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(30)).current;
  const buttonScale = useRef(new Animated.Value(1)).current;
  const mountedRef = useRef(true);
  const loginInFlightRef = useRef(false);
  const loginAttemptIdRef = useRef(0);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 500, useNativeDriver: true }),
      Animated.timing(slideAnim, { toValue: 0, duration: 500, easing: Easing.out(Easing.back(1)), useNativeDriver: true }),
    ]).start();
  }, []);

  useEffect(() => () => {
    mountedRef.current = false;
    invalidateLoginAttempt(loginInFlightRef, loginAttemptIdRef);
  }, []);

  // Initially empty field values
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [rememberedEmail, setRememberedEmail] = useState('');
  const [rememberedAccountType, setRememberedAccountType] = useState(null);
  const [isRestoringRememberedLogin, setIsRestoringRememberedLogin] = useState(true);

  useEffect(() => {
    let mounted = true;

    const restoreRememberedLogin = async () => {
      try {
        const remembered = await getRememberedCredentials();

        if (mounted && remembered.enabled) {
          setEmail(remembered.email);
          setRememberedEmail(String(remembered.email || '').trim().toLowerCase());
          setRememberedAccountType(remembered.accountTypeHint);
          setRememberMe(true);
        }
      } finally {
        if (mounted) {
          setIsRestoringRememberedLogin(false);
        }
      }
    };

    restoreRememberedLogin();

    return () => {
      mounted = false;
    };
  }, []);

  const animatePress = (callback) => {
    Animated.sequence([
      Animated.timing(buttonScale, { toValue: 0.95, duration: 100, useNativeDriver: true }),
      Animated.timing(buttonScale, { toValue: 1, duration: 120, useNativeDriver: true }),
    ]).start(() => {
      if (callback) callback();
    });
  };

  const handleSignIn = async () => {
    const attemptId = claimLoginAttempt(loginInFlightRef, loginAttemptIdRef);
    if (!attemptId) return;

    setAuthError('');
    if (!email || !password) {
      releaseLoginAttempt(loginInFlightRef, loginAttemptIdRef, attemptId);
      Alert.alert('Validation Error', 'Please enter both email and password.');
      return;
    }

    setIsLoading(true);

    try {
      const normalizedEmail = email.trim().toLowerCase();
      const preferredAccountType = rememberMe && normalizedEmail === rememberedEmail
        ? rememberedAccountType
        : null;
      const result = await loginWithResolvedAccountType(email, password, {
        preferredAccountType,
      });

      if (!mountedRef.current || loginAttemptIdRef.current !== attemptId) return;

      if (result.success) {
        if (rememberMe) {
          try {
            await saveRememberedCredentials(email, result.accountType);
          } catch {
            // Remembered-login persistence must not block authentication.
          }
        } else {
          try {
            await clearRememberedCredentials();
          } catch {
            // Remembered-login cleanup must not block authentication.
          }
        }

        await login(result.token, result.user, result.accountType);
        return;
      }

      setAuthError(result.message || 'Unable to authenticate. Please check your credentials.');
      const isRoleInactive =
        result.attemptedAccountType === ACCOUNT_TYPES.EMPLOYEE &&
        String(result.message || '').trim().toLowerCase() ===
          'your role is inactive. please contact the administrator.';

      const alertTitle = isRoleInactive ? 'Role Inactive' : 'Sign In Failed';
      const alertMessage = result.message || 'Unable to authenticate. Please check your credentials.';

      const alertButtons = isRoleInactive
        ? [
            { text: 'Try Again', style: 'cancel' },
            {
              text: 'Create New Account',
              onPress: () => navigation.navigate(ROUTES.CREATE_ACCOUNT),
            },
          ]
        : [
            { text: 'Try Again', style: 'cancel' },
          ];

      Alert.alert(alertTitle, alertMessage, alertButtons);
    } catch (error) {
      if (!mountedRef.current || loginAttemptIdRef.current !== attemptId) return;
      const message = error?.message || 'Unable to sign in. Please try again.';
      setAuthError(message);
      Alert.alert('Sign In Failed', message);
    } finally {
      if (
        mountedRef.current &&
        releaseLoginAttempt(loginInFlightRef, loginAttemptIdRef, attemptId)
      ) {
        setIsLoading(false);
      }
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.keyboardAvoidingContainer}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <BackgroundGrid />
        <Animated.View style={[styles.mainWrapper, { width: cardWidth, opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>
          <LogoHeader showBack={false} />

          <View style={[styles.formCard, { padding: cardPadding }]}>
            <Text style={styles.welcomeTag}>WELCOME BACK</Text>
            <Text style={[styles.titleText, isSmallDevice && { fontSize: 19 }]}>
              Sign in to PeopleHRSync
            </Text>

            {authError ? (
              <Text style={styles.authError} accessibilityRole="alert">
                {authError}
              </Text>
            ) : null}

            {/* Email Field */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>EMAIL ADDRESS</Text>
              <View style={[styles.inputContainer, isSmallDevice && { height: 46 }]}>
                <Ionicons
                  name="mail"
                  size={20}
                  color={colors.primary}
                  style={styles.inputIcon}
                />
                <TextInput
                  style={styles.textInput}
                  value={email}
                  onChangeText={setEmail}
                  placeholder="Enter your email address"
                  placeholderTextColor={colors.placeholder}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  textContentType="username"
                  importantForAutofill="yes"
                />
              </View>
            </View>

            {/* Password Field */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>PASSWORD</Text>
              <View style={[styles.inputContainer, isSmallDevice && { height: 46 }]}>
                <Ionicons
                  name="lock-closed"
                  size={20}
                  color={colors.primary}
                  style={styles.inputIcon}
                />
                <TextInput
                  style={styles.textInput}
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Enter your password"
                  placeholderTextColor={colors.placeholder}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoComplete="current-password"
                  textContentType="password"
                  importantForAutofill="yes"
                />
                <TouchableOpacity
                  onPress={() => setShowPassword(!showPassword)}
                  style={styles.eyeIconPressable}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name={showPassword ? 'eye-outline' : 'eye-off-outline'}
                    size={20}
                    color={colors.textSecondary}
                  />
                </TouchableOpacity>
              </View>
            </View>

            {/* Remember Me & Forgot Password Row */}
            <View style={styles.optionsRow}>
              <TouchableOpacity
                style={styles.rememberMeContainer}
                onPress={() => setRememberMe(!rememberMe)}
                activeOpacity={0.8}
              >
                <View
                  style={[
                    styles.checkbox,
                    rememberMe && styles.checkboxChecked,
                  ]}
                >
                  {rememberMe && (
                    <Ionicons name="checkmark" size={14} color={colors.white} />
                  )}
                </View>
                <Text style={styles.rememberMeText}>Remember me</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => navigation.navigate(ROUTES.FORGOT_PASSWORD, { email })}
                activeOpacity={0.7}
              >
                <Text style={styles.forgotPasswordText}>Forgot password?</Text>
              </TouchableOpacity>
            </View>

            {/* Sign In Button */}
            <Animated.View style={{ transform: [{ scale: buttonScale }] }}>
              <TouchableOpacity
                style={[styles.primaryButton, isSmallDevice && { height: 48 }]}
                onPress={() => animatePress(handleSignIn)}
                disabled={isLoading || isRestoringRememberedLogin}
                activeOpacity={0.85}
              >
                {isLoading || isRestoringRememberedLogin ? (
                  <ActivityIndicator color={colors.white} size="small" />
                ) : (
                  <Text style={styles.primaryButtonText}>Sign In</Text>
                )}
              </TouchableOpacity>
            </Animated.View>

            {/* Footer Create Account */}
            <View style={styles.footerRow}>
              <Text style={styles.footerText}>Don't have an account? </Text>
              <TouchableOpacity
                onPress={() => navigation.navigate(ROUTES.CREATE_ACCOUNT)}
                activeOpacity={0.7}
              >
                <Text style={styles.accentText}>Create account</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboardAvoidingContainer: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 24,
  },
  mainWrapper: {
    alignSelf: 'center',
  },
  formCard: {
    backgroundColor: colors.white,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    shadowColor: colors.primaryShadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.08,
    shadowRadius: 24,
    elevation: 6,
  },
  welcomeTag: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primary,
    letterSpacing: 1.5,
    marginBottom: 6,
  },
  titleText: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.textHeading,
    marginBottom: 20,
    letterSpacing: -0.3,
  },
  authError: {
    marginTop: -spacing.md,
    marginBottom: spacing.xxl,
    color: colors.error,
    fontSize: 12,
    fontWeight: '600',
  },
  inputGroup: {
    marginBottom: 18,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
    letterSpacing: 0.6,
    marginBottom: 8,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBackground,
    borderRadius: 14,
    borderWidth: 1.2,
    borderColor: colors.inputBorder,
    paddingHorizontal: 14,
    height: 52,
  },
  inputIcon: {
    marginRight: 10,
  },
  textInput: {
    flex: 1,
    fontSize: 14,
    color: colors.textPrimary,
    fontWeight: '500',
  },
  eyeIconPressable: {
    padding: 6,
  },
  optionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
    marginBottom: 24,
  },
  rememberMeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.8,
    borderColor: colors.inputBorder,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  checkboxChecked: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  rememberMeText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textHeading,
  },
  forgotPasswordText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
  },
  primaryButton: {
    backgroundColor: colors.primary,
    borderRadius: 14,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 4,
    marginBottom: 20,
  },
  primaryButtonText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  footerText: {
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  accentText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
  },
});


