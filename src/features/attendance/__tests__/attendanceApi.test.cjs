const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

function loadLocationGuard() {
  const filename = path.resolve(__dirname, '..', '..', '..', 'services', 'attendanceLocationGuard.js');
  const code = babel.transformSync(fs.readFileSync(filename, 'utf8'), {
    filename,
    presets: ['babel-preset-expo'],
  }).code;
  const module = { exports: {} };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`)(require, module, module.exports);
  return module.exports;
}

class FakeFormData {
  constructor() {
    this.entries = [];
  }

  append(name, value) {
    this.entries.push([name, value]);
  }
}

function loadAttendanceApi(post) {
  const filename = path.resolve(__dirname, '..', 'attendanceApi.js');
  const source = fs.readFileSync(filename, 'utf8');
  const code = babel.transformSync(source, {
    filename,
    presets: ['babel-preset-expo'],
  }).code;
  const module = { exports: {} };
  const dependencies = {
    '../../services/apiClient': { apiClient: { post, get: async () => [] } },
    '../../services/attendanceLocationGuard': loadLocationGuard(),
    '../auth/authStorage': { getUserSession: async () => ({ token: 'test-token' }) },
  };
  const factory = vm.runInNewContext(
    `(function(require, module, exports) { ${code}\n})`,
    { FormData: FakeFormData, Promise, Date, String, Number, Boolean, Object, Array, Error }
  );
  factory((request) => dependencies[request] || require(request), module, module.exports);
  return module.exports;
}

const selfie = {
  uri: 'file:///cache/attendance-selfies/checkin.jpg',
  name: 'checkin.jpg',
  type: 'image/jpeg',
};

function trustedLocation(overrides = {}) {
  return {
    latitude: 17.4483983,
    longitude: 78.3865542,
    accuracy: 12,
    capturedAt: Date.now(),
    mockLocationStatus: 'not-detected',
    ...overrides,
  };
}

test('builds exact check-in multipart fields without Accuracy or manual headers', async () => {
  const calls = [];
  const onLifecycleEvent = () => {};
  const api = loadAttendanceApi(async (...args) => {
    calls.push(args);
    return { message: 'Check-in successful' };
  });

  const result = await api.checkInAttendance(
    {
      selfie,
      ...trustedLocation(),
      address: 'Hyderabad',
    },
    { onLifecycleEvent }
  );

  assert.equal(result.success, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], '/api/Attendance/checkin');
  assert.equal(calls[0][2].token, 'test-token');
  assert.equal(calls[0][2].authSession.token, 'test-token');
  assert.equal(calls[0][2].timeout, 45000);
  assert.equal(calls[0][2].headers, undefined);
  assert.strictEqual(calls[0][2].onLifecycleEvent, onLifecycleEvent);
  assert.deepEqual(calls[0][1].entries.map(([name]) => name), [
    'Selfie',
    'Latitude',
    'Longitude',
    'Address',
  ]);
  assert.equal(calls[0][1].entries[0][1].type, 'image/jpeg');
  assert.equal(calls[0][1].entries.some(([name]) => name === 'Accuracy'), false);
});

test('checkout includes the same binary selfie and optional location reason', async () => {
  const calls = [];
  const api = loadAttendanceApi(async (...args) => {
    calls.push(args);
    return { message: 'Check-out successful' };
  });

  const result = await api.checkOutAttendance({
    selfie,
    ...trustedLocation(),
    address: '',
    locationChangeReason: 'Working from an approved alternate office.',
  });

  assert.equal(result.success, true);
  assert.equal(calls[0][0], '/api/Attendance/checkout');
  assert.equal(calls[0][2].authSession.token, 'test-token');
  assert.deepEqual(calls[0][1].entries.map(([name]) => name), [
    'Selfie',
    'Latitude',
    'Longitude',
    'LocationChangeReason',
  ]);
  assert.strictEqual(calls[0][1].entries[0][1].uri, selfie.uri);
});

test('confirmed spoofing is rejected before check-in or checkout can post', async () => {
  const calls = [];
  const api = loadAttendanceApi(async (...args) => {
    calls.push(args);
    return {};
  });
  const spoofed = trustedLocation({ mockLocationStatus: 'mocked' });

  const checkIn = await api.checkInAttendance({ selfie, ...spoofed });
  const checkOut = await api.checkOutAttendance({
    selfie,
    ...spoofed,
    locationChangeReason: 'Approved office location changed for this checkout.',
  });

  assert.equal(checkIn.code, 'MOCK_LOCATION_DETECTED');
  assert.equal(checkOut.code, 'MOCK_LOCATION_DETECTED');
  assert.equal(calls.length, 0);
});

test('checkout reason reuses the validated location context without adding multipart fields', async () => {
  const calls = [];
  const api = loadAttendanceApi(async (...args) => {
    calls.push(args);
    return { message: 'Check-out successful' };
  });
  const result = await api.checkOutAttendance({
    selfie,
    ...trustedLocation({ capturedAt: Date.now() - 60000 }),
    locationChangeReason: 'Working from an approved alternate office.',
  });

  assert.equal(result.success, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].entries.some(([name]) => name === 'Accuracy'), false);
  assert.equal(calls[0][1].entries.some(([name]) => name === 'Mocked'), false);
  assert.equal(calls[0][1].entries.some(([name]) => name === 'CapturedAt'), false);
});

test('uses the backend verification ticket in both attendance fields', () => {
  const api = loadAttendanceApi(async () => ({}));
  const form = api.buildAttendanceFormData({
    selfie,
    latitude: 17.4,
    longitude: 78.3,
    verificationId: 'verification-guid',
  });

  assert.equal(form.entries.find(([name]) => name === 'VerificationId')[1], 'verification-guid');
  assert.equal(form.entries.find(([name]) => name === 'LivenessVerificationToken')[1], 'verification-guid');
});

test('rejects multipart construction when selfie or coordinates are missing', () => {
  const api = loadAttendanceApi(async () => ({}));

  assert.throws(
    () => api.buildAttendanceFormData({ latitude: 1, longitude: 2 }),
    /selfie is required/i
  );
  assert.throws(
    () => api.buildAttendanceFormData({ selfie, latitude: 'invalid', longitude: 2 }),
    /valid attendance location/i
  );
});

test('adds exact attendance security fields to Check-In and Check-Out multipart payloads', async () => {
  const calls = [];
  const api = loadAttendanceApi(async (...args) => {
    calls.push(args);
    return { message: 'ok' };
  });
  const security = {
    securityAttemptId: 'a0b1c2d3-e4f5-4678-9abc-def012345678',
    securityAuthorizationToken: 'temporary-authorization',
    idempotencyKey: '11111111-2222-4333-8444-555555555555',
  };

  await api.checkInAttendance({ selfie, ...trustedLocation(), ...security });
  await api.checkOutAttendance({ selfie, ...trustedLocation(), ...security });

  for (const [, form] of calls) {
    assert.equal(form.entries.find(([name]) => name === 'SecurityAttemptId')[1], security.securityAttemptId);
    assert.equal(form.entries.find(([name]) => name === 'SecurityAuthorizationToken')[1], security.securityAuthorizationToken);
    assert.equal(form.entries.find(([name]) => name === 'IdempotencyKey')[1], security.idempotencyKey);
  }
});

test('rejects incomplete security authorization fields', () => {
  const api = loadAttendanceApi(async () => ({}));
  assert.throws(() => api.buildAttendanceFormData({
    selfie,
    latitude: 17.4,
    longitude: 78.3,
    securityAttemptId: 'attempt-only',
  }), /complete attendance security authorization/i);
});

