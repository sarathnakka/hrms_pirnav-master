const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

function compileModule(name, dependencies = {}) {
  const filename = path.resolve(__dirname, '..', name);
  const source = fs.readFileSync(filename, 'utf8');
  const code = babel.transformSync(source, { filename, presets: ['babel-preset-expo'] }).code;
  const module = { exports: {} };
  const factory = vm.runInNewContext(`(function(require,module,exports){${code}\n})`, {
    Date,
    Error,
    Promise,
    Number,
    Math,
  });
  factory((request) => dependencies[request] || require(request), module, module.exports);
  return module.exports;
}

function loadController() {
  const blink = compileModule('attendanceBlinkDetection.js');
  const alignment = compileModule('attendanceFaceAlignment.js');
  return compileModule('attendanceAutoCapture.js', {
    './attendanceBlinkDetection': blink,
    './attendanceFaceAlignment': alignment,
  });
}

const guide = { x: 0, y: 0, width: 200, height: 280 };

function face(eyeOpen) {
  return [{
    bounds: { x: 25, y: 35, width: 150, height: 210 },
    leftEyeOpenProbability: eyeOpen,
    rightEyeOpenProbability: eyeOpen,
  }];
}

function runDoubleBlink(api, attempt) {
  let alignment = { ready: false, stableFrames: 0, position: null, detectedAt: 0, message: '' };
  let blink = compileModule('attendanceBlinkDetection.js').createBlinkState();
  let result;

  const sample = (eyes, timestamp, faces = face(eyes)) => {
    result = api.processAutoCaptureSample({
      attempt,
      currentSessionId: attempt.sessionId,
      alignmentState: alignment,
      blinkState: blink,
      faces,
      guideFrame: guide,
      timestamp,
    });
    alignment = result.alignment;
    blink = result.blink;
    return result;
  };

  sample(0.9, 1000);
  sample(0.9, 1100);
  sample(0.9, 1200);
  sample(0.1, 1300);
  sample(0.9, 1400);
  sample(0.1, 1650);
  const completion = sample(0.9, 1750);
  return { completion, sample, getBlink: () => blink };
}

test('second blink claims capture once and later detector samples cannot reset it', async () => {
  const api = loadController();
  const attempt = api.createAutoCaptureAttempt({ id: 1, sessionId: 7, mode: 'registration' });
  api.setAutoCaptureCameraReady(attempt, true);

  const sequence = runDoubleBlink(api, attempt);
  assert.equal(sequence.completion.completedThisFrame, true);
  assert.equal(sequence.completion.claim.claimed, true);
  assert.equal(attempt.phase, api.AUTO_CAPTURE_PHASE.CAPTURING);

  let takePhotoCalls = 0;
  let prepareCalls = 0;
  let parentCalls = 0;
  const outcome = await api.captureAndHandOff({
    capturePhoto: async () => {
      takePhotoCalls += 1;
      prepareCalls += 1;
      return { uri: 'private-selfie' };
    },
    isCurrent: () => true,
    onCaptured: async () => {
      parentCalls += 1;
      return { success: true };
    },
    onStale: async () => assert.fail('current attempt must not be discarded'),
  });

  const completedBlink = sequence.getBlink();
  const laterSample = sequence.sample(undefined, 1900, []);
  const repeatedSample = sequence.sample(0.9, 2000);
  assert.equal(laterSample.ignored, true);
  assert.equal(repeatedSample.ignored, true);
  assert.equal(laterSample.blink.blinkCount, 2);
  assert.equal(completedBlink.blinkCount, 2);
  assert.equal(takePhotoCalls, 1);
  assert.equal(prepareCalls, 1);
  assert.equal(parentCalls, 1);
  assert.equal(outcome.status, 'success');
});

test('camera not ready queues the completed attempt and promotes it once started', () => {
  const api = loadController();
  const attempt = api.createAutoCaptureAttempt({ id: 2, sessionId: 8, mode: 'checkin' });
  const sequence = runDoubleBlink(api, attempt);

  assert.equal(sequence.completion.claim.claimed, true);
  assert.equal(sequence.completion.claim.queued, true);
  assert.equal(attempt.phase, api.AUTO_CAPTURE_PHASE.CAPTURE_QUEUED);
  api.setAutoCaptureCameraReady(attempt, true);
  const promotion = api.promoteQueuedAutoCapture(attempt, 8);
  assert.equal(promotion.promoted, true);
  assert.equal(attempt.phase, api.AUTO_CAPTURE_PHASE.CAPTURING);
});

test('capture rejection enters error and a fresh retry can claim once', () => {
  const api = loadController();
  const failed = api.createAutoCaptureAttempt({ id: 3, sessionId: 9, mode: 'checkout' });
  api.setAutoCaptureCameraReady(failed, true);
  runDoubleBlink(api, failed);
  assert.equal(api.markAutoCaptureFailed(failed), true);
  assert.equal(failed.phase, api.AUTO_CAPTURE_PHASE.ERROR);

  const retry = api.createAutoCaptureAttempt({ id: 4, sessionId: 10, mode: 'checkout' });
  api.setAutoCaptureCameraReady(retry, true);
  const sequence = runDoubleBlink(api, retry);
  assert.equal(sequence.completion.claim.claimed, true);
  assert.equal(retry.phase, api.AUTO_CAPTURE_PHASE.CAPTURING);
});

test('closing invalidates late capture and prevents the parent callback', async () => {
  const api = loadController();
  const attempt = api.createAutoCaptureAttempt({ id: 5, sessionId: 11, mode: 'registration' });
  let removed = 0;
  let parentCalls = 0;
  api.invalidateAutoCaptureAttempt(attempt);

  const outcome = await api.captureAndHandOff({
    capturePhoto: async () => ({ uri: 'late-private-selfie' }),
    isCurrent: () => attempt.mounted,
    onCaptured: async () => { parentCalls += 1; return { success: true }; },
    onStale: async () => { removed += 1; },
  });

  assert.equal(outcome.status, 'stale');
  assert.equal(removed, 1);
  assert.equal(parentCalls, 0);
});

test('camera integration uses VisionCamera 5 start and photo APIs', () => {
  const source = fs.readFileSync(
    path.resolve(__dirname, '..', 'AttendanceSelfieCamera.jsx'),
    'utf8'
  );
  assert.match(source, /onStarted=\{handleCameraStarted\}/);
  assert.doesNotMatch(source, /onInitialized=/);
  assert.match(source, /photoOutput\.capturePhotoToFile\(/);
});

test('native photo settlement stops the capture watchdog before selfie preparation', () => {
  const source = fs.readFileSync(
    path.resolve(__dirname, '..', 'AttendanceSelfieCamera.jsx'),
    'utf8'
  );
  const resolvedAt = source.indexOf("devCaptureLog('take-photo-resolved'");
  const stoppedAt = source.indexOf('onNativePhotoSettled?.()', resolvedAt);
  const preparationAt = source.indexOf('prepareAttendanceSelfie(', resolvedAt);
  assert.ok(resolvedAt >= 0);
  assert.ok(stoppedAt > resolvedAt);
  assert.ok(preparationAt > stoppedAt);
});
