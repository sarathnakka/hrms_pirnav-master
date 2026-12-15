export function claimLoginAttempt(inFlightRef, attemptIdRef) {
  if (inFlightRef.current) return null;

  inFlightRef.current = true;
  attemptIdRef.current += 1;
  return attemptIdRef.current;
}

export function releaseLoginAttempt(inFlightRef, attemptIdRef, attemptId) {
  if (attemptIdRef.current !== attemptId) return false;
  inFlightRef.current = false;
  return true;
}

export function invalidateLoginAttempt(inFlightRef, attemptIdRef) {
  attemptIdRef.current += 1;
  inFlightRef.current = false;
}
