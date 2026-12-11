const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

function loadModule(name) {
  const filename = path.resolve(__dirname, '..', name);
  const source = fs.readFileSync(filename, 'utf8');
  const code = babel.transformSync(source, { filename, presets: ['babel-preset-expo'] }).code;
  const module = { exports: {} };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`)(require, module, module.exports);
  return module.exports;
}

test('counts two open-closed-open blinks and completes only after eyes reopen', () => {
  const api = loadModule('attendanceBlinkDetection.js');
  let state = api.createBlinkState();
  const frame = (left, right, timestamp) => {
    state = api.advanceBlinkDetection(state, {
      faceReady: true,
      leftEyeOpenProbability: left,
      rightEyeOpenProbability: right,
      timestamp,
    });
  };

  frame(0.9, 0.9, 1000);
  frame(0.1, 0.1, 1200);
  frame(0.9, 0.9, 1300);
  assert.equal(state.blinkCount, 1);
  assert.equal(state.completed, false);
  frame(0.1, 0.1, 1550);
  assert.equal(state.completed, false);
  frame(0.9, 0.9, 1650);
  assert.equal(state.blinkCount, 2);
  assert.equal(state.completed, true);
});

test('rejects prolonged closure and resets progress when the face is invalid', () => {
  const api = loadModule('attendanceBlinkDetection.js');
  let state = api.createBlinkState();
  state = api.advanceBlinkDetection(state, { faceReady: true, leftEyeOpenProbability: 0.9, rightEyeOpenProbability: 0.9, timestamp: 1000 });
  state = api.advanceBlinkDetection(state, { faceReady: true, leftEyeOpenProbability: 0.1, rightEyeOpenProbability: 0.1, timestamp: 1200 });
  state = api.advanceBlinkDetection(state, { faceReady: true, leftEyeOpenProbability: 0.9, rightEyeOpenProbability: 0.9, timestamp: 2200 });
  assert.equal(state.blinkCount, 0);
  state = { ...state, blinkCount: 1 };
  state = api.advanceBlinkDetection(state, { faceReady: false, timestamp: 2300 });
  assert.equal(state.blinkCount, 0);
});
