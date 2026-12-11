const fs = require('fs');
const path = require('path');
const vm = require('vm');
const test = require('node:test');
const assert = require('node:assert/strict');

function loadPipeline() {
  const file = path.join(__dirname, '..', 'attendanceAttemptPipeline.js');
  const source = fs.readFileSync(file, 'utf8')
    .replace('export function isUsableAttendanceLocation', 'function isUsableAttendanceLocation')
    .replace('export function getOrCreateAttemptLocationPromise', 'function getOrCreateAttemptLocationPromise')
    .replace('export async function waitForAttendancePrerequisites', 'async function waitForAttendancePrerequisites')
    .concat('\nmodule.exports = { isUsableAttendanceLocation, getOrCreateAttemptLocationPromise, waitForAttendancePrerequisites };');
  const sandbox = { module: { exports: {} }, exports: {}, Promise };
  vm.runInNewContext(source, sandbox, { filename: file });
  return sandbox.module.exports;
}

test('accepts a fresh accurate prefetched location and rejects stale or inaccurate ones', () => {
  const { isUsableAttendanceLocation } = loadPipeline();
  const now = 100000;
  const base = { success: true, capturedAt: now - 1000, location: { latitude: 1, longitude: 2, accuracy: 25 } };
  assert.equal(isUsableAttendanceLocation(base, { now }), true);
  assert.equal(isUsableAttendanceLocation({ ...base, capturedAt: now - 31000 }, { now }), false);
  assert.equal(isUsableAttendanceLocation({ ...base, location: { ...base.location, accuracy: 201 } }, { now }), false);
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
