const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

function loadHashModule() {
  const filename = path.resolve(__dirname, '..', 'attendanceIntegrityHash.js');
  const code = babel.transformSync(fs.readFileSync(filename, 'utf8'), {
    filename,
    presets: ['babel-preset-expo'],
  }).code;
  const module = { exports: {} };
  const expoCrypto = {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    CryptoEncoding: { BASE64: 'base64', HEX: 'hex' },
    digestStringAsync: async (_algorithm, value, options) =>
      crypto.createHash('sha256').update(value, 'utf8').digest(options.encoding),
  };
  const dependencies = {
    'expo-crypto': expoCrypto,
    '../../services/installationIdService': { getInstallationId: async () => 'stable-installation' },
    '../../services/attendanceLocationGuard': {
      MOCK_LOCATION_STATUS: { DETECTED: 'mocked', NOT_DETECTED: 'not-detected', UNKNOWN: 'unknown' },
    },
  };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`, { BigInt })(
    (request) => dependencies[request] || require(request), module, module.exports
  );
  return module.exports;
}

test('matches a known .NET decimal canonical string and SHA-256 base64url vector', async () => {
  const hash = loadHashModule();
  const evidence = hash.createAttendanceEvidenceSnapshot({
    latitude: 17.4400805,
    longitude: -78.3821045,
    accuracy: 18.505,
    capturedAt: 1766485815000,
    mockLocationStatus: 'not-detected',
  });
  const result = await hash.computeAttendanceRequestHash({
    attemptId: 'A0B1C2D3-E4F5-4678-9ABC-DEF012345678',
    challengeNonce: 'nonce-Example_123',
    attendanceType: 'CheckIn',
    platform: 'Android',
    evidence,
    deviceIdHash: 'ABCDEF0123456789',
  });

  assert.equal(result.canonical, 'ATTENDANCE_V1|a0b1c2d3-e4f5-4678-9abc-def012345678|nonce-Example_123|CheckIn|Android|17.440081|-78.382105|18.51|1766485815000|abcdef0123456789');
  assert.equal(result.requestHash, 'n4mEBeKaz6ac818935tEfgtoPq9sOJsJcaNgGZDBLDU');
  assert.equal(result.requestHash.includes('='), false);
});

test('uses backend .NET midpoint-away-from-zero formatting for edge cases', () => {
  const { formatDotNetFixed } = loadHashModule();
  assert.equal(formatDotNetFixed(1.2345665, 6), '1.234567');
  assert.equal(formatDotNetFixed(1.2345675, 6), '1.234568');
  assert.equal(formatDotNetFixed(-1.2345665, 6), '-1.234567');
  assert.equal(formatDotNetFixed(-1.2345675, 6), '-1.234568');
  assert.equal(formatDotNetFixed(18.505, 2), '18.51');
  assert.equal(formatDotNetFixed(18.515, 2), '18.52');
});

test('preserves unknown mock status as null and rejects malformed evidence identifiers', () => {
  const hash = loadHashModule();
  const evidence = hash.createAttendanceEvidenceSnapshot({
    latitude: -0,
    longitude: 0,
    accuracy: 10,
    capturedAt: 1766485815000,
    mockLocationStatus: 'unknown',
  });
  assert.equal(evidence.isMockLocationReported, null);
  assert.equal(evidence.latitudeText, '0.000000');
  assert.throws(() => hash.buildAttendanceCanonicalString({
    attemptId: 'not-a-uuid',
    challengeNonce: 'nonce',
    attendanceType: 'CheckIn',
    evidence,
  }), /attempt ID is invalid/i);
});

test('hashes the stable installation identifier as lowercase SHA-256 hex', async () => {
  const hash = loadHashModule();
  const expected = crypto.createHash('sha256').update('stable-installation').digest('hex');
  assert.equal(await hash.getAttendanceDeviceIdHash(), expected);
});
