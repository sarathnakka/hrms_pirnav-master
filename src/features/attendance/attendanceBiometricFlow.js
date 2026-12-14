export async function executeBiometricStage({
  mode,
  flowType,
  selfie,
  blinkCount,
  consentAccepted,
  consentVersion,
  register,
  verify,
  onVerified,
}) {
  if (mode === 'registration') {
    const result = await register({
      selfie,
      consentAccepted,
      consentVersion,
      blinkVerified: blinkCount >= 2,
      blinkCount,
    });
    return { kind: 'registration', result, continuedToAttendance: false };
  }

  const result = await verify({
    selfie,
    attendanceType: flowType === 'checkout' ? 'CheckOut' : 'CheckIn',
    blinkVerified: blinkCount >= 2,
    blinkCount,
  });
  if (!result.success || !result.verificationId) {
    return { kind: 'verification', result, continuedToAttendance: false };
  }

  onVerified(result.verificationId);
  return { kind: 'verification', result, continuedToAttendance: true };
}
