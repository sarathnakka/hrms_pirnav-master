const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

function loadGuard() {
  const filename = path.resolve(__dirname, '..', '..', '..', 'services', 'attendanceLocationGuard.js');
  const code = babel.transformSync(fs.readFileSync(filename, 'utf8'), {
    filename,
    presets: ['babel-preset-expo'],
  }).code;
  const module = { exports: {} };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`)(require, module, module.exports);
  return module.exports;
}

test('accepts quality GPS while preserving mock authenticity as unknown or not detected', () => {
  const { validateAttendanceLocationContext } = loadGuard();
  const now = 100000;
  const base = { latitude: 17.4, longitude: 78.3, accuracy: 20, capturedAt: now - 1000 };

  const notDetected = validateAttendanceLocationContext(
    { ...base, mockLocationStatus: 'not-detected' },
    { now }
  );
  const unknown = validateAttendanceLocationContext(base, { now });

  assert.equal(notDetected.valid, true);
  assert.equal(notDetected.mockLocationStatus, 'not-detected');
  assert.equal(unknown.valid, true);
  assert.equal(unknown.mockLocationStatus, 'unknown');
});

test('rejects mock, stale, inaccurate, and out-of-range location contexts', () => {
  const { validateAttendanceLocationContext } = loadGuard();
  const now = 100000;
  const base = { latitude: 17.4, longitude: 78.3, accuracy: 20, capturedAt: now - 1000 };

  assert.equal(
    validateAttendanceLocationContext({ ...base, mockLocationStatus: 'mocked' }, { now }).code,
    'MOCK_LOCATION_DETECTED'
  );
  assert.equal(
    validateAttendanceLocationContext({ ...base, capturedAt: now - 30001 }, { now }).code,
    'LOCATION_STALE'
  );
  assert.equal(
    validateAttendanceLocationContext({ ...base, accuracy: 201 }, { now }).code,
    'LOCATION_ACCURACY_TOO_LOW'
  );
  assert.equal(
    validateAttendanceLocationContext({ ...base, longitude: 181 }, { now }).code,
    'LOCATION_COORDINATES_INVALID'
  );
});
