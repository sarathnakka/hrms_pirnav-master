export const REQUIRED_STABLE_FACE_FRAMES = 3;
export const FACE_RESULT_STALE_MS = 800;

function isFiniteRect(rect) {
  return (
    Number.isFinite(rect?.x) &&
    Number.isFinite(rect?.y) &&
    Number.isFinite(rect?.width) &&
    Number.isFinite(rect?.height) &&
    rect.width > 0 &&
    rect.height > 0
  );
}

export function evaluateFaceAlignment(faces, guideFrame) {
  if (!Array.isArray(faces) || faces.length === 0) {
    return { valid: false, message: 'Position your face inside the frame.' };
  }
  if (faces.length > 1) {
    return { valid: false, message: 'Only one person should be visible.' };
  }

  const bounds = faces[0]?.bounds;
  if (!isFiniteRect(bounds) || !isFiniteRect(guideFrame)) {
    return { valid: false, message: 'Position your face inside the frame.' };
  }

  const widthRatio = bounds.width / guideFrame.width;
  const heightRatio = bounds.height / guideFrame.height;
  if (widthRatio < 0.44 || heightRatio < 0.44) {
    return { valid: false, message: 'Move closer.' };
  }
  if (widthRatio > 1.08 || heightRatio > 1.12) {
    return { valid: false, message: 'Move back.' };
  }

  const faceCenterX = bounds.x + bounds.width / 2;
  const faceCenterY = bounds.y + bounds.height / 2;
  const guideCenterX = guideFrame.x + guideFrame.width / 2;
  const guideCenterY = guideFrame.y + guideFrame.height / 2;
  const centerX = (faceCenterX - guideCenterX) / guideFrame.width;
  const centerY = (faceCenterY - guideCenterY) / guideFrame.height;
  if (Math.abs(centerX) > 0.14 || Math.abs(centerY) > 0.14) {
    return { valid: false, message: 'Center your face.' };
  }

  return {
    valid: true,
    message: 'Hold still.',
    position: { centerX, centerY, area: widthRatio * heightRatio },
  };
}

export function advanceFaceStability(current, faces, guideFrame, timestamp = Date.now()) {
  const result = evaluateFaceAlignment(faces, guideFrame);
  if (!result.valid) {
    return { ready: false, stableFrames: 0, position: null, detectedAt: 0, message: result.message };
  }

  const previous = current?.position;
  const fresh = current?.detectedAt > 0 && timestamp - current.detectedAt <= FACE_RESULT_STALE_MS;
  const steady =
    fresh &&
    previous &&
    Math.abs(previous.centerX - result.position.centerX) <= 0.05 &&
    Math.abs(previous.centerY - result.position.centerY) <= 0.05 &&
    Math.abs(previous.area - result.position.area) <= Math.max(previous.area * 0.28, 0.03);
  const stableFrames = steady ? current.stableFrames + 1 : 1;
  const ready = stableFrames >= REQUIRED_STABLE_FACE_FRAMES;

  return {
    ready,
    stableFrames,
    position: result.position,
    detectedAt: timestamp,
    message: ready ? 'Face aligned.' : 'Hold still.',
  };
}
