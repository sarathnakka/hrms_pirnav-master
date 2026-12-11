export const REQUIRED_BLINKS = 2;
export const BLINK_MIN_CLOSED_MS = 50;
export const BLINK_MAX_CLOSED_MS = 900;
export const BLINK_COOLDOWN_MS = 180;

const EYE_CLOSED_THRESHOLD = 0.35;
const EYE_OPEN_THRESHOLD = 0.68;

export function createBlinkState() {
  return {
    blinkCount: 0,
    completed: false,
    phase: 'waiting-open',
    closedStartedAt: 0,
    lastBlinkAt: 0,
    instruction: 'Position your face inside the frame.',
  };
}

export function getBlinkInstruction(blinkCount) {
  if (blinkCount >= REQUIRED_BLINKS) return 'Double-blink completed.';
  return blinkCount === 0 ? 'Blink once.' : 'Blink one more time.';
}

export function advanceBlinkDetection(
  current,
  {
    faceReady,
    leftEyeOpenProbability,
    rightEyeOpenProbability,
    timestamp = Date.now(),
  }
) {
  const state = current || createBlinkState();
  const left = Number(leftEyeOpenProbability);
  const right = Number(rightEyeOpenProbability);

  if (!faceReady || !Number.isFinite(left) || !Number.isFinite(right)) {
    return createBlinkState();
  }

  const bothOpen = left >= EYE_OPEN_THRESHOLD && right >= EYE_OPEN_THRESHOLD;
  const bothClosed = left <= EYE_CLOSED_THRESHOLD && right <= EYE_CLOSED_THRESHOLD;

  if (state.completed) return state;

  if (state.phase === 'waiting-open') {
    if (!bothOpen) {
      return { ...state, instruction: 'Open both eyes and look at the camera.' };
    }
    return { ...state, phase: 'open', instruction: getBlinkInstruction(state.blinkCount) };
  }

  if (state.phase === 'open') {
    if (bothClosed && timestamp - state.lastBlinkAt >= BLINK_COOLDOWN_MS) {
      return {
        ...state,
        phase: 'closed',
        closedStartedAt: timestamp,
        instruction: 'Open your eyes.',
      };
    }
    return { ...state, instruction: getBlinkInstruction(state.blinkCount) };
  }

  if (state.phase === 'closed') {
    const closedDuration = timestamp - state.closedStartedAt;
    if (closedDuration > BLINK_MAX_CLOSED_MS) {
      return {
        ...state,
        phase: 'waiting-open',
        closedStartedAt: 0,
        instruction: 'Open your eyes and perform a natural blink.',
      };
    }
    if (!bothOpen) return state;

    if (closedDuration < BLINK_MIN_CLOSED_MS) {
      return {
        ...state,
        phase: 'open',
        closedStartedAt: 0,
        instruction: getBlinkInstruction(state.blinkCount),
      };
    }

    const blinkCount = Math.min(REQUIRED_BLINKS, state.blinkCount + 1);
    const completed = blinkCount >= REQUIRED_BLINKS;
    return {
      ...state,
      blinkCount,
      completed,
      phase: 'open',
      closedStartedAt: 0,
      lastBlinkAt: timestamp,
      instruction: completed ? 'Double-blink completed.' : getBlinkInstruction(blinkCount),
    };
  }

  return createBlinkState();
}
