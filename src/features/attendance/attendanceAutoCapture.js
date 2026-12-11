import { advanceBlinkDetection } from './attendanceBlinkDetection';
import { advanceFaceStability, FACE_RESULT_STALE_MS } from './attendanceFaceAlignment';

export const AUTO_CAPTURE_PHASE = {
  DETECTING: 'detecting',
  CAPTURE_QUEUED: 'captureQueued',
  CAPTURING: 'capturing',
  PROCESSING: 'processing',
  ERROR: 'error',
  COMPLETED: 'completed',
  INVALIDATED: 'invalidated',
};

export function createAutoCaptureAttempt({ id, sessionId, mode }) {
  return {
    id,
    sessionId,
    mode,
    phase: AUTO_CAPTURE_PHASE.DETECTING,
    cameraReady: false,
    mounted: true,
    captureClaimed: false,
  };
}

export function setAutoCaptureCameraReady(attempt, ready) {
  if (!attempt || attempt.phase === AUTO_CAPTURE_PHASE.INVALIDATED) return false;
  attempt.cameraReady = Boolean(ready);
  return true;
}

export function claimAutoCaptureAttempt(attempt, {
  currentSessionId,
  completedThisFrame,
  alignmentReady,
  detectedAt,
  now = Date.now(),
  staleAfterMs = FACE_RESULT_STALE_MS,
}) {
  let reason = '';

  if (!attempt) reason = 'missing-attempt';
  else if (!attempt.mounted) reason = 'not-mounted';
  else if (attempt.sessionId !== currentSessionId) reason = 'stale-session';
  else if (attempt.phase !== AUTO_CAPTURE_PHASE.DETECTING) reason = `phase-${attempt.phase}`;
  else if (attempt.captureClaimed) reason = 'already-claimed';
  else if (!completedThisFrame) reason = 'no-completion-edge';
  else if (!alignmentReady) reason = 'alignment-not-ready';
  else if (!detectedAt || now - detectedAt > staleAfterMs) reason = 'stale-detection';

  if (reason) return { claimed: false, queued: false, reason };

  attempt.captureClaimed = true;
  attempt.phase = attempt.cameraReady
    ? AUTO_CAPTURE_PHASE.CAPTURING
    : AUTO_CAPTURE_PHASE.CAPTURE_QUEUED;
  return {
    claimed: true,
    queued: !attempt.cameraReady,
    reason: attempt.cameraReady ? 'claimed' : 'camera-not-ready-queued',
  };
}

export function promoteQueuedAutoCapture(attempt, currentSessionId) {
  if (!attempt) return { promoted: false, reason: 'missing-attempt' };
  if (!attempt.mounted) return { promoted: false, reason: 'not-mounted' };
  if (attempt.sessionId !== currentSessionId) return { promoted: false, reason: 'stale-session' };
  if (attempt.phase !== AUTO_CAPTURE_PHASE.CAPTURE_QUEUED) {
    return { promoted: false, reason: `phase-${attempt.phase}` };
  }
  if (!attempt.cameraReady) return { promoted: false, reason: 'camera-not-ready' };

  attempt.phase = AUTO_CAPTURE_PHASE.CAPTURING;
  return { promoted: true, reason: 'camera-started' };
}

export function processAutoCaptureSample({
  attempt,
  currentSessionId,
  alignmentState,
  blinkState,
  faces,
  guideFrame,
  timestamp,
}) {
  if (
    !attempt ||
    !attempt.mounted ||
    attempt.sessionId !== currentSessionId ||
    attempt.phase !== AUTO_CAPTURE_PHASE.DETECTING ||
    attempt.captureClaimed
  ) {
    return {
      ignored: true,
      alignment: alignmentState,
      blink: blinkState,
      completedThisFrame: false,
      claim: { claimed: false, queued: false, reason: 'attempt-not-detecting' },
    };
  }

  const alignment = advanceFaceStability(
    alignmentState,
    faces,
    guideFrame,
    timestamp
  );
  const face = faces?.length === 1 ? faces[0] : null;
  const previousBlinkCount = blinkState.blinkCount;
  const wasCompleted = blinkState.completed;
  const blink = advanceBlinkDetection(blinkState, {
    faceReady: alignment.ready,
    leftEyeOpenProbability: face?.leftEyeOpenProbability,
    rightEyeOpenProbability: face?.rightEyeOpenProbability,
    timestamp,
  });
  const completedThisFrame = !wasCompleted && blink.completed;
  const claim = claimAutoCaptureAttempt(attempt, {
    currentSessionId,
    completedThisFrame,
    alignmentReady: alignment.ready,
    detectedAt: timestamp,
    now: timestamp,
  });

  return {
    ignored: false,
    alignment,
    blink,
    previousBlinkCount,
    completedThisFrame,
    claim,
  };
}

export function markAutoCaptureProcessing(attempt) {
  if (!attempt || attempt.phase !== AUTO_CAPTURE_PHASE.CAPTURING) return false;
  attempt.phase = AUTO_CAPTURE_PHASE.PROCESSING;
  return true;
}

export function markAutoCaptureCompleted(attempt) {
  if (!attempt || attempt.phase === AUTO_CAPTURE_PHASE.INVALIDATED) return false;
  attempt.phase = AUTO_CAPTURE_PHASE.COMPLETED;
  return true;
}

export function markAutoCaptureFailed(attempt) {
  if (!attempt || attempt.phase === AUTO_CAPTURE_PHASE.INVALIDATED) return false;
  attempt.phase = AUTO_CAPTURE_PHASE.ERROR;
  return true;
}

export function invalidateAutoCaptureAttempt(attempt) {
  if (!attempt) return;
  attempt.mounted = false;
  attempt.cameraReady = false;
  attempt.phase = AUTO_CAPTURE_PHASE.INVALIDATED;
}

export async function captureAndHandOff({ capturePhoto, isCurrent, onCaptured, onStale }) {
  const selfie = await capturePhoto();

  if (!isCurrent()) {
    await onStale(selfie);
    return { status: 'stale' };
  }

  const result = await onCaptured(selfie);
  return { status: result?.success ? 'success' : 'failed', selfie, result };
}
