const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

function loadProvider(nativeModule, platform = 'android', projectNumber = '887638172525') {
  const filename = path.resolve(__dirname, '..', 'attendanceIntegrityProvider.js');
  const code = babel.transformSync(fs.readFileSync(filename, 'utf8'), { filename, presets: ['babel-preset-expo'] }).code;
  const module = { exports: {} };
  const deps = {
    'expo-constants': { __esModule: true, default: { expoConfig: { extra: { attendanceSecurity: { googleCloudProjectNumber: projectNumber } } } } },
    'react-native': { Platform: { OS: platform } },
    '@expo/app-integrity': nativeModule,
  };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`)(
    (request) => deps[request] || require(request), module, module.exports
  );
  return module.exports;
}

test('prepares once with the verified project number and requests a fresh token', async () => {
  const calls = [];
  const provider = loadProvider({
    prepareIntegrityTokenProviderAsync: async (number) => calls.push(['prepare', number]),
    requestIntegrityCheckAsync: async (hash) => { calls.push(['request', hash]); return 'token'; },
  });
  assert.equal((await provider.requestIntegrityToken('hash-one')).token, 'token');
  assert.equal((await provider.requestIntegrityToken('hash-two')).token, 'token');
  assert.deepEqual(calls, [
    ['prepare', '887638172525'],
    ['request', 'hash-one'],
    ['request', 'hash-two'],
  ]);
});

test('re-prepares once when the native provider has expired', async () => {
  let prepares = 0;
  let requests = 0;
  const provider = loadProvider({
    prepareIntegrityTokenProviderAsync: async () => { prepares += 1; },
    requestIntegrityCheckAsync: async () => {
      requests += 1;
      if (requests === 1) throw Object.assign(new Error('provider expired'), { code: 'ERR_APP_INTEGRITY_PROVIDER_INVALID' });
      return 'recovered-token';
    },
  });
  assert.equal((await provider.requestIntegrityToken('hash')).token, 'recovered-token');
  assert.equal(prepares, 2);
  assert.equal(requests, 2);
});

test('isolates iOS and rejects missing Android project configuration', async () => {
  const ios = loadProvider({}, 'ios');
  assert.equal((await ios.requestIntegrityToken('hash')).unsupported, true);
  const android = loadProvider({}, 'android', '');
  await assert.rejects(() => android.prepareIntegrityProvider(), /not configured/i);
});
