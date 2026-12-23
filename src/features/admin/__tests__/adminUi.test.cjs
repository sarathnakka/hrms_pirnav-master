const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const fs = require('node:fs');
const babel = require('@babel/core');

function loadModule(filename) {
  const source = fs.readFileSync(filename, 'utf8');
  const code = babel.transformSync(source, { filename, presets: ['babel-preset-expo'] }).code;
  const module = { exports: {} };
  const factory = vm.runInNewContext(`(function(require, module, exports) { ${code}\n})`, {
    Array,
    Map,
    Object,
    Set,
    String,
  });
  factory(require, module, module.exports);
  return module.exports;
}

const adminFile = (name) => path.resolve(__dirname, '..', name);
const plain = (value) => JSON.parse(JSON.stringify(value));

test('authorized modules are grouped without changing canonical permission names', () => {
  const { buildAuthorizedModuleSections } = loadModule(adminFile('adminUiModel.js'));
  const sections = plain(buildAuthorizedModuleSections([
    { moduleId: 1, moduleName: 'Employees' },
    { moduleId: 2, moduleName: 'Payroll' },
    { moduleId: 3, moduleName: 'Audit Logs' },
  ]));

  assert.deepEqual(sections.flatMap((section) => section.data.map((item) => item.canonicalName)).sort(), [
    'Audit Logs',
    'Employees',
    'Payroll',
  ]);
  assert.equal(sections.find((section) => section.key === 'payroll').data[0].readOnly, true);
});

test('module search can return only records already present in the authorized input', () => {
  const { buildAuthorizedModuleSections } = loadModule(adminFile('adminUiModel.js'));
  const authorized = [{ moduleId: 1, moduleName: 'Employees' }];

  assert.deepEqual(plain(buildAuthorizedModuleSections(authorized, 'payroll')), []);
  assert.deepEqual(
    plain(buildAuthorizedModuleSections(authorized, 'employee')).flatMap((section) => section.data.map((item) => item.moduleName)),
    ['Employees']
  );
});

test('unknown, malformed, duplicate, and blocked module records fail closed', () => {
  const { buildAuthorizedModuleSections } = loadModule(adminFile('adminUiModel.js'));
  const sections = plain(buildAuthorizedModuleSections([
    null,
    {},
    { moduleName: '' },
    { moduleName: 'Unknown Backend Module' },
    { moduleName: 'Settings' },
    { moduleId: 1, moduleName: 'Employees' },
    { moduleId: 2, moduleName: 'Employees' },
  ]));

  assert.deepEqual(sections.flatMap((section) => section.data.map((item) => item.moduleName)), ['Employees']);
});

test('read-only presentation metadata contains no mutation or navigation behavior', () => {
  const { getAdminModulePresentation } = loadModule(adminFile('adminUiModel.js'));
  const payroll = plain(getAdminModulePresentation('Payroll'));

  assert.equal(payroll.readOnly, true);
  assert.equal(payroll.canonicalName, 'Payroll');
  assert.equal('onPress' in payroll, false);
  assert.equal('endpoint' in payroll, false);
});

test('dashboard filters blocked Phase 6 modules before building searchable sections', () => {
  const source = fs.readFileSync(adminFile('AdminDashboardScreen.jsx'), 'utf8');
  assert.match(source, /filterSafeAdminModules\(viewableModules\)/);
  assert.match(source, /buildAuthorizedModuleSections\(safeViewableModules, moduleQuery\)/);
  assert.doesNotMatch(source, /buildAuthorizedModuleSections\(viewableModules/);
});

test('dashboard interaction is limited to the registered implemented route map', () => {
  const source = fs.readFileSync(adminFile('AdminDashboardScreen.jsx'), 'utf8');
  assert.match(source, /IMPLEMENTED_ADMIN_MODULE_ROUTES\[module\.moduleName\]/);
  assert.match(source, /\? \(\) => navigation\.navigate\(IMPLEMENTED_ADMIN_MODULE_ROUTES\[module\.moduleName\]\)/);
  assert.match(source, /: undefined/);
  assert.match(source, /onPress \? \(/);
});

test('shared read-only badge is presentational and does not expose an action', () => {
  const source = fs.readFileSync(adminFile('AdminUI.jsx'), 'utf8');
  const component = source.slice(source.indexOf('export function AdminReadOnlyBadge'), source.indexOf('export function AdminStatePanel'));
  assert.match(component, /View only/);
  assert.doesNotMatch(component, /onPress|TouchableOpacity/);
});
