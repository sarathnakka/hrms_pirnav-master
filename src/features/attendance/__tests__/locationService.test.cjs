const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

function loadLocationService(locationOverrides = {}) {
  const alerts = [];
  const location = {
    Accuracy: { High: 4 },
    requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
    getForegroundPermissionsAsync: async () => ({ status: 'granted' }),
    getCurrentPositionAsync: async () => ({
      coords: { latitude: 17.4, longitude: 78.3, accuracy: 20 },
    }),
    reverseGeocodeAsync: async () => [{ city: 'Hyderabad', country: 'India' }],
    ...locationOverrides,
  };
  const filename = path.resolve(__dirname, '..', '..', '..', 'services', 'locationService.js');
  const source = fs.readFileSync(filename, 'utf8');
  const code = babel.transformSync(source, {
    filename,
    presets: ['babel-preset-expo'],
  }).code;
  const module = { exports: {} };
  const dependencies = {
    'expo-location': location,
    'react-native': { Alert: { alert: (...args) => alerts.push(args) } },
  };
  const factory = vm.runInNewContext(
    `(function(require, module, exports) { ${code}\n})`,
    { Promise, Date, Number, String, Boolean, Object, Array, Error, setTimeout, clearTimeout }
  );
  factory((request) => dependencies[request] || require(request), module, module.exports);
  return { api: module.exports, alerts };
}

test('prefetch checks existing permission without prompting or alerting', async () => {
  let requested = 0;
  let located = 0;
  const { api, alerts } = loadLocationService({
    requestForegroundPermissionsAsync: async () => {
      requested += 1;
      return { status: 'denied' };
    },
    getForegroundPermissionsAsync: async () => ({ status: 'denied' }),
    getCurrentPositionAsync: async () => {
      located += 1;
      return null;
    },
  });

  const result = await api.getCurrentLocation({
    requestPermission: false,
    showAlerts: false,
  });

  assert.equal(result.success, false);
  assert.equal(result.code, 'LOCATION_PERMISSION_REQUIRED');
  assert.equal(requested, 0);
  assert.equal(located, 0);
  assert.equal(alerts.length, 0);
});

test('permission is requested only through the explicit permission helper', async () => {
  let requested = 0;
  const { api } = loadLocationService({
    requestForegroundPermissionsAsync: async () => {
      requested += 1;
      return { status: 'granted', canAskAgain: true };
    },
  });

  const status = await api.getLocationPermissionStatus();
  assert.equal(status.status, 'granted');
  assert.equal(requested, 0);
  const permission = await api.requestLocationPermission();
  assert.equal(permission.status, 'granted');
  assert.equal(requested, 1);
});

test('returns accurate coordinates without waiting indefinitely for optional address', async () => {
  const stages = [];
  let geocodeCompleted = false;
  const { api } = loadLocationService({
    reverseGeocodeAsync: async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      geocodeCompleted = true;
      return [{ city: 'Hyderabad' }];
    },
  });
  const result = await api.getCurrentLocation({
    addressWaitMs: 5,
    onStage: (event) => stages.push(event.stage),
  });

  assert.equal(result.success, true);
  assert.equal(result.location.address, '');
  assert.equal(geocodeCompleted, false);
  assert.ok(stages.includes('permission-result'));
  assert.ok(stages.includes('location-permission-start'));
  assert.ok(stages.includes('location-permission-end'));
  assert.ok(stages.includes('gps-start'));
  assert.ok(stages.includes('gps-end'));
  assert.ok(stages.includes('reverse-geocode-start'));
  assert.ok(stages.includes('gps-fix'));
});

test('keeps the existing 200 meter accuracy rejection', async () => {
  const { api, alerts } = loadLocationService({
    getCurrentPositionAsync: async () => ({
      coords: { latitude: 17.4, longitude: 78.3, accuracy: 250 },
    }),
  });

  const result = await api.getCurrentLocation();

  assert.equal(result.success, false);
  assert.equal(result.message, 'Location accuracy too low');
  assert.equal(alerts.length, 1);
});
