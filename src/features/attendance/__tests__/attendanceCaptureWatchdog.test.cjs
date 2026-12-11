const fs = require('fs');
const path = require('path');
const vm = require('vm');
const test = require('node:test');
const assert = require('node:assert/strict');

function loadWatchdog() {
  const file = path.join(__dirname, '..', 'attendanceCaptureWatchdog.js');
  const source = fs.readFileSync(file, 'utf8')
    .replace('export function createCaptureWatchdog', 'function createCaptureWatchdog')
    .concat('\nmodule.exports = { createCaptureWatchdog };');
  const sandbox = { module: { exports: {} }, exports: {}, setTimeout, clearTimeout };
  vm.runInNewContext(source, sandbox, { filename: file });
  return sandbox.module.exports;
}

test('photo settlement prevents delayed and timeout callbacks', async () => {
  const { createCaptureWatchdog } = loadWatchdog();
  const events = [];
  const watchdog = createCaptureWatchdog({
    attemptId: 7,
    delayedMs: 5,
    timeoutMs: 10,
    onDelayed: () => events.push('delayed'),
    onTimeout: () => events.push('timeout'),
  });
  watchdog.stop();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(events, []);
});

test('an old cancelled watchdog cannot affect a new attempt', async () => {
  const { createCaptureWatchdog } = loadWatchdog();
  const events = [];
  const oldWatchdog = createCaptureWatchdog({
    attemptId: 1,
    delayedMs: 5,
    timeoutMs: 10,
    onDelayed: (id) => events.push(`old-delayed-${id}`),
    onTimeout: (id) => events.push(`old-timeout-${id}`),
  });
  oldWatchdog.cancel();
  const currentWatchdog = createCaptureWatchdog({
    attemptId: 2,
    delayedMs: 5,
    timeoutMs: 30,
    onDelayed: (id) => events.push(`current-delayed-${id}`),
    onTimeout: (id) => events.push(`current-timeout-${id}`),
  });
  await new Promise((resolve) => setTimeout(resolve, 12));
  currentWatchdog.stop();
  assert.deepEqual(events, ['current-delayed-2']);
});
