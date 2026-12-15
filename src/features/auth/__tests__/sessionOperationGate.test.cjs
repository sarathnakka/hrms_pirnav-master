const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

function loadModule(filename) {
  const source = fs.readFileSync(filename, 'utf8');
  const code = babel.transformSync(source, { filename, presets: ['babel-preset-expo'] }).code;
  const module = { exports: {} };
  const factory = vm.runInNewContext(`(function(require, module, exports) { ${code}\n})`);
  factory(require, module, module.exports);
  return module.exports;
}

const authFile = (name) => path.resolve(__dirname, '..', name);

test('a newer session operation invalidates every older async result', () => {
  const { createSessionOperationGate } = loadModule(authFile('sessionOperationGate.js'));
  const gate = createSessionOperationGate();
  const restore = gate.begin();
  const login = gate.begin();

  assert.equal(gate.isCurrent(restore), false);
  assert.equal(gate.isCurrent(login), true);
  assert.equal(gate.current(), login);
});

test('logout invalidation prevents late profile enrichment from becoming current', () => {
  const { createSessionOperationGate } = loadModule(authFile('sessionOperationGate.js'));
  const gate = createSessionOperationGate();
  const enrichment = gate.begin();
  gate.begin();

  assert.equal(gate.isCurrent(enrichment), false);
});

test('AuthContext gates profile persistence and state updates by session operation', () => {
  const source = fs.readFileSync(authFile('AuthContext.jsx'), 'utf8');
  assert.match(source, /sessionOperationsRef\.current\.begin\(\)/);
  assert.match(source, /sessionOperationsRef\.current\.isCurrent\(operationId\)/);
  assert.match(source, /if \(!mountedRef\.current \|\| !sessionOperationsRef\.current\.isCurrent\(operationId\)\) return;/);
  assert.match(source, /await updateStoredUser\(enrichedUser\);\s+if \(!mountedRef\.current \|\| !sessionOperationsRef\.current\.isCurrent\(operationId\)\) return;/);
});
