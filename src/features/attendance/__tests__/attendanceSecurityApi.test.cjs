const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

const ATTEMPT = 'a0b1c2d3-e4f5-4678-9abc-def012345678';

function loadApi(post) {
  const filename = path.resolve(__dirname, '..', 'attendanceSecurityApi.js');
  const code = babel.transformSync(fs.readFileSync(filename, 'utf8'), { filename, presets: ['babel-preset-expo'] }).code;
  const module = { exports: {} };
  const hash = {
    ATTENDANCE_CANONICAL_TEMPLATE: 'template',
    normalizeAttendanceType: (value) => value === 'checkout' || value === 'CheckOut' ? 'CheckOut' : 'CheckIn',
    normalizeAttemptId: (value) => {
      const text = String(value || '').toLowerCase();
      if (!/^[0-9a-f-]{36}$/.test(text)) throw new Error('invalid');
      return text;
    },
  };
  const deps = {
    '../../services/apiClient': { apiClient: { post } },
    '../auth/authStorage': { getUserSession: async () => ({ token: 'jwt' }) },
    './attendanceIntegrityHash': hash,
  };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`, { Date })(
    (request) => deps[request] || require(request), module, module.exports
  );
  return module.exports;
}

function challenge(type = 'CheckIn') {
  return {
    attemptId: ATTEMPT,
    challengeNonce: 'nonce',
    attendanceType: type,
    platform: 'Android',
    expiresAtUtc: new Date(Date.now() + 60000).toISOString(),
    canonicalHashTemplate: 'template',
  };
}

test('sends exact CheckIn and CheckOut challenge requests with the authenticated session', async () => {
  const calls = [];
  const api = loadApi(async (...args) => { calls.push(args); return challenge(args[1].attendanceType); });
  assert.equal((await api.createAttendanceSecurityChallenge({ attendanceType: 'checkin', deviceIdHash: 'abc', appVersion: '1.0.3' })).success, true);
  assert.equal((await api.createAttendanceSecurityChallenge({ attendanceType: 'checkout', deviceIdHash: 'abc', appVersion: '1.0.3' })).success, true);
  assert.deepEqual(calls.map((call) => call[1].attendanceType), ['CheckIn', 'CheckOut']);
  assert.equal(calls[0][0], '/api/AttendanceSecurity/challenge');
  assert.equal(calls[0][2].token, 'jwt');
  assert.equal(calls[0][1].platform, 'Android');
});

test('rejects malformed, expired, cross-type, and wrong-template challenges', () => {
  const api = loadApi(async () => ({}));
  assert.equal(api.validateChallengeResponse({}, { attendanceType: 'CheckIn' }).success, false);
  assert.equal(api.validateChallengeResponse({ ...challenge(), expiresAtUtc: new Date(Date.now() - 1).toISOString() }, { attendanceType: 'CheckIn' }).success, false);
  assert.equal(api.validateChallengeResponse(challenge('CheckOut'), { attendanceType: 'CheckIn' }).success, false);
  assert.equal(api.validateChallengeResponse({ ...challenge(), canonicalHashTemplate: 'wrong' }, { attendanceType: 'CheckIn' }).success, false);
});

test('accepts only current authorized responses with a non-expired token', () => {
  const api = loadApi(async () => ({}));
  const valid = {
    attemptId: ATTEMPT,
    authorized: true,
    securityAuthorizationToken: 'authorization',
    authorizationExpiresAtUtc: new Date(Date.now() + 60000).toISOString(),
  };
  assert.equal(api.validateSecurityAuthorization(valid, ATTEMPT).success, true);
  assert.equal(api.validateSecurityAuthorization({ ...valid, authorized: false }, ATTEMPT).success, false);
  assert.equal(api.validateSecurityAuthorization({ ...valid, attemptId: '11111111-2222-4333-8444-555555555555' }, ATTEMPT).success, false);
  assert.equal(api.validateSecurityAuthorization({ ...valid, authorizationExpiresAtUtc: new Date(Date.now() - 1).toISOString() }, ATTEMPT).success, false);
});

test('maps technical security failures to safe employee messages', async () => {
  const error = Object.assign(new Error('raw backend details'), {
    status: 403,
    data: { errorCode: 'MOCK_LOCATION_DETECTED' },
  });
  const api = loadApi(async () => { throw error; });
  const result = await api.verifyAttendanceSecurity({ attemptId: ATTEMPT });
  assert.equal(result.success, false);
  assert.match(result.message, /Simulated location detected/);
  assert.equal(result.message.includes('raw backend'), false);
});
