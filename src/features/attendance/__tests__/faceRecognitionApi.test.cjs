const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

class FakeFormData {
  constructor() { this.entries = []; }
  append(name, value) { this.entries.push([name, value]); }
}

function loadApi(post) {
  const filename = path.resolve(__dirname, '..', 'faceRecognitionApi.js');
  const source = fs.readFileSync(filename, 'utf8');
  const code = babel.transformSync(source, { filename, presets: ['babel-preset-expo'] }).code;
  const module = { exports: {} };
  const factory = vm.runInNewContext(`(function(require,module,exports){${code}\n})`, { FormData: FakeFormData, Promise, String, Number, Boolean, Error });
  factory((request) => ({
    '../../services/apiClient': { apiClient: { post, get: async () => ({}) } },
    '../auth/authStorage': { getUserSession: async () => ({ token: 'token' }) },
  }[request] || require(request)), module, module.exports);
  return module.exports;
}

const selfie = { uri: 'file:///selfie.jpg', name: 'selfie.jpg', type: 'image/jpeg' };

test('registration sends the exact consent, blink, and approved image fields', async () => {
  let call;
  const api = loadApi(async (...args) => { call = args; return { message: 'saved' }; });
  const result = await api.registerFace({ selfie, consentAccepted: true, blinkVerified: true, blinkCount: 2 });
  assert.equal(result.success, true);
  assert.equal(call[0], '/api/FaceRecognition/register');
  assert.deepEqual(call[1].entries.map(([name]) => name), ['ConsentAccepted', 'ConsentVersion', 'BlinkVerified', 'BlinkCount', 'ApprovedImage']);
});

test('verification requires backend verified=true and a real verificationId', async () => {
  const rejected = loadApi(async () => ({ verified: true }));
  const failed = await rejected.verifyFace({ selfie, attendanceType: 'CheckIn', blinkVerified: true, blinkCount: 2 });
  assert.equal(failed.success, false);

  let call;
  const accepted = loadApi(async (...args) => { call = args; return { verified: true, verificationId: 'server-guid' }; });
  const result = await accepted.verifyFace({ selfie, attendanceType: 'CheckOut', blinkVerified: true, blinkCount: 2 });
  assert.equal(result.success, true);
  assert.equal(result.verificationId, 'server-guid');
  assert.equal(call[0], '/api/FaceRecognition/verify');
  assert.deepEqual(call[1].entries.map(([name]) => name), ['AttendanceType', 'BlinkVerified', 'BlinkCount', 'CapturedImage']);
});
