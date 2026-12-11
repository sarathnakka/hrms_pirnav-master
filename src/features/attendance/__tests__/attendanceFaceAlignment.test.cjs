const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

function loadModule() {
  const filename = path.resolve(__dirname, '..', 'attendanceFaceAlignment.js');
  const source = fs.readFileSync(filename, 'utf8');
  const code = babel.transformSync(source, { filename, presets: ['babel-preset-expo'] }).code;
  const module = { exports: {} };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`)(require, module, module.exports);
  return module.exports;
}

const guide = { x: 50, y: 100, width: 200, height: 280 };

test('accepts a centered face that reasonably fills the visible oval', () => {
  const { evaluateFaceAlignment } = loadModule();
  const result = evaluateFaceAlignment([{ bounds: { x: 62, y: 110, width: 176, height: 250 } }], guide);
  assert.equal(result.valid, true);
});

test('rejects oversized and multiple faces', () => {
  const { evaluateFaceAlignment } = loadModule();
  assert.equal(evaluateFaceAlignment([{ bounds: { x: 20, y: 60, width: 240, height: 340 } }], guide).message, 'Move back.');
  assert.equal(evaluateFaceAlignment([{ bounds: guide }, { bounds: guide }], guide).valid, false);
});

test('requires consecutive fresh stable detections', () => {
  const { advanceFaceStability, REQUIRED_STABLE_FACE_FRAMES } = loadModule();
  const faces = [{ bounds: { x: 70, y: 120, width: 160, height: 230 } }];
  let state;
  for (let index = 0; index < REQUIRED_STABLE_FACE_FRAMES; index += 1) {
    state = advanceFaceStability(state, faces, guide, 1000 + index * 220);
  }
  assert.equal(state.ready, true);
});
