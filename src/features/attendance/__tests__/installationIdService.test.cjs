const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

function loadService(store) {
  const filename = path.resolve(__dirname, '..', '..', '..', 'services', 'installationIdService.js');
  const source = fs.readFileSync(filename, 'utf8');
  const code = babel.transformSync(source, { filename, presets: ['babel-preset-expo'] }).code;
  const module = { exports: {} };
  let creations = 0;
  const dependencies = {
    'expo-crypto': { randomUUID: () => { creations += 1; return 'new-installation-id'; } },
    'expo-secure-store': {
      getItemAsync: async (key) => store.get(key) ?? null,
      setItemAsync: async (key, value) => { store.set(key, value); },
    },
  };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`)(
    (request) => dependencies[request] || require(request), module, module.exports
  );
  return { service: module.exports, getCreations: () => creations };
}

test('preserves an existing FCM installation ID without rotation', async () => {
  const store = new Map([['peoplehrsync_installation_id', 'existing-installation-id']]);
  const { service, getCreations } = loadService(store);
  assert.equal(await service.getInstallationId(), 'existing-installation-id');
  assert.equal(await service.getStoredInstallationId(), 'existing-installation-id');
  assert.equal(getCreations(), 0);
});

test('creates one app-scoped installation ID and reuses it across callers', async () => {
  const store = new Map();
  const { service, getCreations } = loadService(store);
  const ids = await Promise.all([service.getInstallationId(), service.getInstallationId()]);
  assert.deepEqual(ids, ['new-installation-id', 'new-installation-id']);
  assert.equal(getCreations(), 1);
  assert.equal(store.get('peoplehrsync_installation_id'), 'new-installation-id');
});
