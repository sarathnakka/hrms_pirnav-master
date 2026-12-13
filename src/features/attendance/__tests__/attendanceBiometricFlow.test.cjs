const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

function loadFlow() {
  const filename = path.resolve(__dirname, '..', 'attendanceBiometricFlow.js');
  const source = fs.readFileSync(filename, 'utf8');
  const code = babel.transformSync(source, { filename, presets: ['babel-preset-expo'] }).code;
  const module = { exports: {} };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`)(require, module, module.exports);
  return module.exports;
}

test('registration calls register once and never continues to attendance', async () => {
  const { executeBiometricStage } = loadFlow();
  let registerCalls = 0;
  let verifyCalls = 0;
  let attendanceCalls = 0;
  const result = await executeBiometricStage({
    mode: 'registration',
    selfie: { uri: 'private-selfie' },
    blinkCount: 2,
    consentAccepted: true,
    consentVersion: '1.0',
    register: async () => { registerCalls += 1; return { success: true }; },
    verify: async () => { verifyCalls += 1; return { success: true }; },
    onVerified: () => { attendanceCalls += 1; },
  });

  assert.equal(result.kind, 'registration');
  assert.equal(registerCalls, 1);
  assert.equal(verifyCalls, 0);
  assert.equal(attendanceCalls, 0);
});

test('verification continues once only with a successful server ticket', async () => {
  const { executeBiometricStage } = loadFlow();
  let attendanceCalls = 0;
  const rejected = await executeBiometricStage({
    mode: 'verification',
    flowType: 'checkin',
    selfie: { uri: 'private-selfie' },
    blinkCount: 2,
    verify: async () => ({ success: false, message: 'not verified' }),
    onVerified: () => { attendanceCalls += 1; },
  });
  assert.equal(rejected.continuedToAttendance, false);
  assert.equal(attendanceCalls, 0);

  const accepted = await executeBiometricStage({
    mode: 'verification',
    flowType: 'checkout',
    selfie: { uri: 'private-selfie' },
    blinkCount: 2,
    verify: async () => ({ success: true, verificationId: 'server-guid' }),
    onVerified: (verificationId) => {
      assert.equal(verificationId, 'server-guid');
      attendanceCalls += 1;
    },
  });
  assert.equal(accepted.continuedToAttendance, true);
  assert.equal(attendanceCalls, 1);
});
