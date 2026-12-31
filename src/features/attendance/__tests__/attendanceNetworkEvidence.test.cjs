const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

function loadProvider(nativeLookup = () => null) {
  const filename = path.resolve(__dirname, '..', 'attendanceNetworkEvidence.js');
  const code = babel.transformSync(fs.readFileSync(filename, 'utf8'), { filename, presets: ['babel-preset-expo'] }).code;
  const module = { exports: {} };
  const deps = {
    'expo-modules-core': { requireOptionalNativeModule: nativeLookup },
    'react-native': { Platform: { OS: 'android' } },
  };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`, { Promise, Set, Object, Error, setTimeout, clearTimeout })(
    (request) => deps[request] || require(request), module, module.exports
  );
  return module.exports;
}

test('normal Wi-Fi, cellular, VPN transports, and detectable proxy are forwarded', async () => {
  const provider = loadProvider();
  for (const [transport, detected] of [
    ['wifi', false], ['cellular', false], ['wifi+vpn', true], ['cellular+vpn', true], ['wifi', true],
  ]) {
    const result = await provider.getAttendanceNetworkEvidence({
      platform: 'android',
      nativeModule: { getNetworkEvidence: async () => ({ transport, vpnOrProxyDetected: detected }) },
    });
    assert.equal(result.networkTransport, transport);
    assert.equal(result.isVpnOrProxyDetected, detected);
  }
});

test('unknown, unavailable, failed, timed-out, and non-Android evidence remains unknown', async () => {
  const provider = loadProvider();
  const cases = [
    { platform: 'ios', nativeModule: { getNetworkEvidence: async () => ({ transport: 'wifi', vpnOrProxyDetected: false }) } },
    { platform: 'android', nativeModule: null },
    { platform: 'android', nativeModule: { getNetworkEvidence: async () => ({ transport: 'unknown', vpnOrProxyDetected: undefined }) } },
    { platform: 'android', nativeModule: { getNetworkEvidence: async () => { throw new Error('native failure'); } } },
    { platform: 'android', nativeModule: { getNetworkEvidence: () => new Promise(() => {}) }, timeoutMs: 1 },
  ];
  for (const options of cases) {
    const result = await provider.getAttendanceNetworkEvidence(options);
    assert.equal(result.isVpnOrProxyDetected, null);
    assert.equal(result.networkTransport, 'unknown');
  }
  const brokenLookup = loadProvider(() => { throw new Error('bridge unavailable'); });
  assert.equal((await brokenLookup.getAttendanceNetworkEvidence()).isVpnOrProxyDetected, null);
});
