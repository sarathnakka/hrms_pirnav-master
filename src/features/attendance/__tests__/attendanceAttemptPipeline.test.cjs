const fs = require('fs');
const path = require('path');
const vm = require('vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const babel = require('@babel/core');

function loadLocationGuard() {
  const filename = path.join(__dirname, '..', '..', '..', 'services', 'attendanceLocationGuard.js');
  const code = babel.transformSync(fs.readFileSync(filename, 'utf8'), {
    filename,
    presets: ['babel-preset-expo'],
  }).code;
  const module = { exports: {} };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`)(require, module, module.exports);
  return module.exports;
}

function loadPipeline() {
  const file = path.join(__dirname, '..', 'attendanceAttemptPipeline.js');
  const source = fs.readFileSync(file, 'utf8');
  const code = babel.transformSync(source, { filename: file, presets: ['babel-preset-expo'] }).code;
  const sandbox = { module: { exports: {} }, exports: {}, Promise };
  const factory = vm.runInNewContext(
    `(function(require,module,exports){${code}\n})`,
    sandbox,
    { filename: file }
  );
  factory(
    (request) => request === '../../services/attendanceLocationGuard'
      ? loadLocationGuard()
      : require(request),
    sandbox.module,
    sandbox.module.exports
  );
  return sandbox.module.exports;
}

test('accepts a fresh accurate prefetched location and rejects stale or inaccurate ones', () => {
  const { isUsableAttendanceLocation } = loadPipeline();
  const now = 100000;
  const base = {
    success: true,
    capturedAt: now - 1000,
    mockLocationStatus: 'not-detected',
    location: { latitude: 1, longitude: 2, accuracy: 25 },
  };
  assert.equal(isUsableAttendanceLocation(base, { now }), true);
  assert.equal(isUsableAttendanceLocation({ ...base, capturedAt: now - 31000 }, { now }), false);
  assert.equal(isUsableAttendanceLocation({ ...base, location: { ...base.location, accuracy: 201 } }, { now }), false);
  assert.equal(isUsableAttendanceLocation({ ...base, mockLocationStatus: 'mocked' }, { now }), false);
  assert.equal(isUsableAttendanceLocation({ ...base, location: { ...base.location, latitude: 91 } }, { now }), false);
});

test('verification and location can be in flight together and both gate attendance readiness', async () => {
  const { waitForAttendancePrerequisites } = loadPipeline();
  let resolveVerification;
  let resolveLocation;
  const verificationPromise = new Promise((resolve) => { resolveVerification = resolve; });
  const locationPromise = new Promise((resolve) => { resolveLocation = resolve; });
  const resultPromise = waitForAttendancePrerequisites({ verificationPromise, locationPromise });

  resolveLocation({ success: true, location: { latitude: 1, longitude: 2 } });
  let settled = false;
  resultPromise.then(() => { settled = true; });
  await Promise.resolve();
  assert.equal(settled, false);
  resolveVerification({ success: true, verificationId: 'server-ticket' });
  assert.equal((await resultPromise).success, true);
});

test('verification failure and cancellation block readiness', async () => {
  const { waitForAttendancePrerequisites } = loadPipeline();
  const location = Promise.resolve({ success: true, location: { latitude: 1, longitude: 2 } });
  const failed = await waitForAttendancePrerequisites({
    verificationPromise: Promise.resolve({ success: false }),
    locationPromise: location,
  });
  assert.equal(failed.reason, 'verification');
  const cancelled = await waitForAttendancePrerequisites({
    verificationPromise: Promise.resolve({ success: true, verificationId: 'ticket' }),
    locationPromise: location,
    isCurrent: () => false,
  });
  assert.equal(cancelled.cancelled, true);
});

test('all consumers share one attempt-scoped native location operation', async () => {
  const { getOrCreateAttemptLocationPromise } = loadPipeline();
  const attempt = {};
  let nativeCalls = 0;
  const factory = async () => {
    nativeCalls += 1;
    return { success: true };
  };

  const first = getOrCreateAttemptLocationPromise(attempt, 'locationPromise', factory);
  const second = getOrCreateAttemptLocationPromise(attempt, 'locationPromise', factory);
  assert.strictEqual(first, second);
  await Promise.all([first, second]);
  assert.equal(nativeCalls, 1);
});
