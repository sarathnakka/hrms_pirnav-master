const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

const ATTEMPT = 'a0b1c2d3-e4f5-4678-9abc-def012345678';

function loadFlow() {
  const filename = path.resolve(__dirname, '..', 'attendanceSecurityFlow.js');
  const code = babel.transformSync(fs.readFileSync(filename, 'utf8'), { filename, presets: ['babel-preset-expo'] }).code;
  const module = { exports: {} };
  const deps = {
    'expo-constants': { __esModule: true, default: { expoConfig: { version: '1.0.3' } } },
    './attendanceIntegrityHash': {
      normalizeAttendanceType: (value) => value === 'checkout' ? 'CheckOut' : 'CheckIn',
      getAttendanceDeviceIdHash: async () => 'unused-default',
      createAttendanceEvidenceSnapshot: (location) => ({
        latitude: location.latitude,
        longitude: location.longitude,
        accuracyMeters: location.accuracy,
        locationTimestampMs: location.capturedAt,
        isMockLocationReported: location.mockLocationStatus === 'unknown' ? null : false,
        latitudeText: Number(location.latitude).toFixed(6),
        longitudeText: Number(location.longitude).toFixed(6),
        accuracyText: Number(location.accuracy).toFixed(2),
      }),
      computeAttendanceRequestHash: async () => ({ requestHash: 'request-hash' }),
    },
    './attendanceIntegrityProvider': { requestIntegrityToken: async () => ({ success: true, token: 'default' }) },
    './attendanceNetworkEvidence': { getAttendanceNetworkEvidence: async () => ({ isVpnOrProxyDetected: null, networkTransport: 'unknown' }) },
    './attendanceSecurityApi': {
      createAttendanceSecurityChallenge: async () => ({ success: false }),
      verifyAttendanceSecurity: async () => ({ success: false }),
    },
  };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`, { Date, Object })(
    (request) => deps[request] || require(request), module, module.exports
  );
  return module.exports;
}

function location(mockLocationStatus = 'not-detected') {
  return {
    success: true,
    location: {
      latitude: 17.44,
      longitude: 78.38,
      accuracy: 20,
      capturedAt: 1766485815000,
      mockLocationStatus,
      address: '',
    },
  };
}

test('uses one device hash and one immutable GPS snapshot across challenge, hash, and verify', async () => {
  const flow = loadFlow();
  const calls = [];
  const result = await flow.authorizeAttendanceSecurity({
    attendanceType: 'checkin',
    deviceIdHashProvider: async () => 'device-hash',
    challengeProvider: async (request) => {
      calls.push(['challenge', request]);
      return { success: true, data: { attemptId: ATTEMPT, challengeNonce: 'nonce', requireIntegrityToken: true } };
    },
    getValidatedLocation: async () => location('unknown'),
    integrityProvider: async (requestHash) => {
      calls.push(['integrity', requestHash]);
      return { success: true, token: 'integrity-token' };
    },
    verificationProvider: async (request) => {
      calls.push(['verify', request]);
      return {
        success: true,
        data: {
          attemptId: ATTEMPT,
          securityAuthorizationToken: 'authorization',
          expiresAt: Date.now() + 60000,
        },
      };
    },
  });

  assert.equal(result.success, true);
  assert.equal(calls[0][1].deviceIdHash, 'device-hash');
  assert.equal(calls[2][1].deviceIdHash, 'device-hash');
  assert.equal(calls[2][1].integrityToken, 'integrity-token');
  assert.equal(calls[2][1].isMockLocationReported, null);
  assert.equal(calls[2][1].isVpnOrProxyDetected, null);
  assert.equal(calls[2][1].networkTransport, 'unknown');
  assert.equal(result.security.locationResult.location.latitude, calls[2][1].latitude);
  assert.equal(result.security.locationResult.location.capturedAt, calls[2][1].locationTimestampMs);
});

test('CheckIn and CheckOut forward fresh network evidence without changing integrity hash', async () => {
  const flow = loadFlow();
  for (const attendanceType of ['checkin', 'checkout']) {
    const order = [];
    let observedRequest;
    const result = await flow.authorizeAttendanceSecurity({
      attendanceType,
      deviceIdHashProvider: async () => 'device-hash',
      challengeProvider: async () => ({ success: true, data: { attemptId: ATTEMPT, challengeNonce: 'nonce', requireIntegrityToken: true } }),
      getValidatedLocation: async () => location(),
      integrityProvider: async (hash) => { order.push('integrity'); assert.equal(hash, 'request-hash'); return { success: true, token: 'token' }; },
      networkEvidenceProvider: async () => { order.push('network'); return { isVpnOrProxyDetected: true, networkTransport: 'wifi+vpn' }; },
      verificationProvider: async (request) => {
        order.push('verify');
        observedRequest = request;
        return { success: true, data: { attemptId: ATTEMPT, securityAuthorizationToken: 'authorization', expiresAt: Date.now() + 60000 } };
      },
    });
    assert.equal(result.success, true);
    assert.deepEqual(order, ['integrity', 'network', 'verify']);
    assert.equal(observedRequest.isVpnOrProxyDetected, true);
    assert.equal(observedRequest.networkTransport, 'wifi+vpn');
    assert.equal(observedRequest.latitude, 17.44);
    assert.equal(observedRequest.integrityToken, 'token');
    assert.equal(observedRequest.faceVerificationSessionId, null);
  }
});

test('does not request an integrity token when backend policy marks it optional', async () => {
  const flow = loadFlow();
  let integrityCalls = 0;
  const result = await flow.authorizeAttendanceSecurity({
    attendanceType: 'checkout',
    deviceIdHashProvider: async () => '',
    challengeProvider: async () => ({ success: true, data: { attemptId: ATTEMPT, challengeNonce: 'nonce', requireIntegrityToken: false } }),
    getValidatedLocation: async () => location(),
    integrityProvider: async () => { integrityCalls += 1; return { success: true, token: 'unexpected' }; },
    verificationProvider: async (request) => ({
      success: request.integrityToken === '',
      data: { attemptId: ATTEMPT, securityAuthorizationToken: 'authorization', expiresAt: Date.now() + 60000 },
    }),
  });
  assert.equal(result.success, true);
  assert.equal(integrityCalls, 0);
});

test('required token failure, location failure, and stale attempt all block authorization', async () => {
  const flow = loadFlow();
  const base = {
    attendanceType: 'checkin',
    deviceIdHashProvider: async () => '',
    challengeProvider: async () => ({ success: true, data: { attemptId: ATTEMPT, challengeNonce: 'nonce', requireIntegrityToken: true } }),
    verificationProvider: async () => { throw new Error('must not verify'); },
  };
  const tokenFailure = await flow.authorizeAttendanceSecurity({
    ...base,
    getValidatedLocation: async () => location(),
    integrityProvider: async () => ({ success: false }),
  });
  assert.equal(tokenFailure.code, 'INTEGRITY_TOKEN_MISSING');
  const locationFailure = await flow.authorizeAttendanceSecurity({
    ...base,
    getValidatedLocation: async () => ({ success: false, code: 'LOCATION_STALE' }),
  });
  assert.equal(locationFailure.code, 'LOCATION_STALE');
  let current = true;
  const cancelled = await flow.authorizeAttendanceSecurity({
    ...base,
    deviceIdHashProvider: async () => { current = false; return ''; },
    getValidatedLocation: async () => location(),
    isCurrent: () => current,
  });
  assert.equal(cancelled.cancelled, true);
});

test('authorization usability enforces token presence and expiration', () => {
  const {
    getAttendanceSecurityMutationFields,
    isMatchingSecurityAttempt,
    isSecurityAuthorizationUsable,
  } = loadFlow();
  const now = 1000;
  assert.equal(isSecurityAuthorizationUsable({ securityAttemptId: ATTEMPT, securityAuthorizationToken: 'token', authorizationExpiresAt: 2000 }, now), true);
  assert.equal(isSecurityAuthorizationUsable({ securityAttemptId: ATTEMPT, securityAuthorizationToken: 'token', authorizationExpiresAt: 999 }, now), false);
  assert.equal(isSecurityAuthorizationUsable({ securityAttemptId: ATTEMPT, authorizationExpiresAt: 2000 }, now), false);
  const attempt = {
    idempotencyKey: 'logical-operation-key',
    continuationExpiresAt: 3000,
    security: {
      securityAttemptId: ATTEMPT,
      securityAuthorizationToken: 'token',
      authorizationExpiresAt: 900,
    },
  };
  const continuation = getAttendanceSecurityMutationFields(attempt, { allowContinuation: true, now });
  assert.equal(continuation.success, true);
  assert.equal(continuation.fields.idempotencyKey, 'logical-operation-key');
  assert.equal(getAttendanceSecurityMutationFields(attempt, { allowContinuation: true, now: 3001 }).success, false);
  assert.equal(isMatchingSecurityAttempt(attempt, ATTEMPT.toUpperCase()), true);
  assert.equal(isMatchingSecurityAttempt(attempt, '11111111-2222-4333-8444-555555555555'), false);
});
