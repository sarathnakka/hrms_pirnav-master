const fs = require('fs');
const path = require('path');
const vm = require('vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const babel = require('@babel/core');

function loadApiClient() {
  let sessionReads = 0;
  const filename = path.resolve(__dirname, '..', '..', '..', 'services', 'apiClient.js');
  const code = babel.transformSync(fs.readFileSync(filename, 'utf8'), {
    filename,
    presets: ['babel-preset-expo'],
  }).code;
  const module = { exports: {} };
  const dependencies = {
    '../config/environment': { environment: { apiBaseUrl: 'https://example.test' } },
    '../features/auth/authStorage': {
      getUserSession: async () => {
        sessionReads += 1;
        return { token: 'stored-token', loginTime: Date.now() };
      },
      isSessionExpired: () => false,
    },
    '../features/auth/sessionManager': { notifySessionExpired: () => {} },
  };
  const fetch = async () => ({ ok: true, status: 200, text: async () => '{}' });
  const factory = vm.runInNewContext(
    `(function(require, module, exports) { ${code}\n})`,
    { AbortController, Boolean, Error, FormData, JSON, Object, Promise, fetch, setTimeout, clearTimeout }
  );
  factory((request) => dependencies[request] || require(request), module, module.exports);
  return { apiClient: module.exports.apiClient, getSessionReads: () => sessionReads };
}

test('attendance request reuses its matching secure session snapshot for preflight validation', async () => {
  const { apiClient, getSessionReads } = loadApiClient();
  const stages = [];
  const authSession = { token: 'attendance-token', loginTime: Date.now() };

  await apiClient.post('/api/Attendance/checkout', { ok: true }, {
    token: authSession.token,
    authSession,
    onLifecycleEvent: ({ stage }) => stages.push(stage),
  });

  assert.equal(getSessionReads(), 0);
  assert.deepEqual(stages, ['SESSION_PRECHECK_PASSED', 'HTTP_REQUEST_STARTED', 'HTTP_RESPONSE_RECEIVED']);
});

test('a mismatched session snapshot cannot bypass the normal secure-session lookup', async () => {
  const { apiClient, getSessionReads } = loadApiClient();
  await apiClient.post('/api/Attendance/checkout', { ok: true }, {
    token: 'stored-token',
    authSession: { token: 'different-token', loginTime: Date.now() },
  });
  assert.equal(getSessionReads(), 1);
});
