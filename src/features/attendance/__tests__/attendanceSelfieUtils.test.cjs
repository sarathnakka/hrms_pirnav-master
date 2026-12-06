const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

function loadUtils(fileSize) {
  const calls = { copied: [], deleted: [], directories: [] };
  const fileSystem = {
    cacheDirectory: 'file:///private-cache/',
    makeDirectoryAsync: async (...args) => calls.directories.push(args),
    copyAsync: async (...args) => calls.copied.push(args),
    getInfoAsync: async () => ({ exists: true, size: fileSize }),
    deleteAsync: async (...args) => calls.deleted.push(args),
  };
  const filename = path.resolve(__dirname, '..', 'attendanceSelfieUtils.js');
  const source = fs.readFileSync(filename, 'utf8');
  const code = babel.transformSync(source, {
    filename,
    presets: ['babel-preset-expo'],
  }).code;
  const module = { exports: {} };
  const factory = vm.runInNewContext(
    `(function(require, module, exports) { ${code}\n})`,
    { Promise, Date, Number, String, Error }
  );

  factory(
    (request) => (request === 'expo-file-system/legacy' ? fileSystem : require(request)),
    module,
    module.exports
  );

  return { api: module.exports, calls };
}

test('prepares a non-empty JPEG in app-private attendance cache', async () => {
  const { api, calls } = loadUtils(1024);
  const selfie = await api.prepareAttendanceSelfie(
    { uri: 'file:///camera/photo.jpg' },
    'checkin'
  );

  assert.match(selfie.uri, /^file:\/\/\/private-cache\/attendance-selfies\//);
  assert.equal(selfie.type, 'image/jpeg');
  assert.equal(selfie.size, 1024);
  assert.equal(calls.copied.length, 1);
  assert.equal(calls.deleted.length, 0);
});

test('rejects and deletes a captured selfie larger than 5 MB', async () => {
  const { api, calls } = loadUtils(5 * 1024 * 1024 + 1);

  await assert.rejects(
    api.prepareAttendanceSelfie({ uri: 'file:///camera/large.jpg' }, 'checkout'),
    /larger than 5 MB/i
  );
  assert.equal(calls.deleted.length, 1);
});

test('cleanup deletes only files owned by the attendance cache', async () => {
  const { api, calls } = loadUtils(1024);

  await api.removeAttendanceSelfie({
    uri: 'file:///private-cache/attendance-selfies/checkin.jpg',
  });
  await api.removeAttendanceSelfie({ uri: 'file:///outside/profile.jpg' });

  assert.equal(calls.deleted.length, 1);
  assert.equal(
    calls.deleted[0][0],
    'file:///private-cache/attendance-selfies/checkin.jpg'
  );
});
