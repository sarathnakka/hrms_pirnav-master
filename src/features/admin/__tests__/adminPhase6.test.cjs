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
  const factory = vm.runInNewContext(`(function(require, module, exports) { ${code}\n})`, {
    Array,
    Object,
    Set,
  });
  factory(require, module, module.exports);
  return module.exports;
}

const adminFile = (name) => path.resolve(__dirname, '..', name);
const plain = (value) => JSON.parse(JSON.stringify(value));

test('Phase 6 uses exact module names and keeps settlement canonical', () => {
  const policy = loadModule(adminFile('adminPhase6Policy.js'));
  assert.deepEqual(plain(policy.ADMIN_PHASE6_MODULES), {
    PERFORMANCE: 'Performance',
    RESIGNATIONS: 'EmployeeExit',
    CLEARANCE: 'Employee Clearance',
    EXIT_INTERVIEWS: 'Exit Interview',
    SETTLEMENT: 'Full & Final Settlement',
    SETTINGS: 'Settings',
  });
  assert.notEqual(policy.ADMIN_PHASE6_MODULES.SETTLEMENT, policy.ADMIN_PHASE6_MODULES.RESIGNATIONS);
});

test('all unsafe Phase 6 launchers are removed from permission results', () => {
  const policy = loadModule(adminFile('adminPhase6Policy.js'));
  const modules = [
    { moduleName: 'Payroll' },
    ...Object.values(policy.ADMIN_PHASE6_MODULES).map((moduleName) => ({ moduleName })),
    { moduleName: 'Audit Logs' },
  ];
  assert.deepEqual(
    plain(policy.filterSafeAdminModules(modules)),
    [{ moduleName: 'Payroll' }, { moduleName: 'Audit Logs' }]
  );
  assert.deepEqual(plain(policy.filterSafeAdminModules(null)), []);
});

test('Admin dashboard applies the Phase 6 fail-closed filter', () => {
  const source = fs.readFileSync(adminFile('AdminDashboardScreen.jsx'), 'utf8');
  assert.match(source, /filterSafeAdminModules\(viewableModules\)/);
  assert.match(source, /buildAuthorizedModuleSections\(safeViewableModules, moduleQuery\)/);
  assert.doesNotMatch(source, /buildAuthorizedModuleSections\(viewableModules/);
});

test('Phase 6A Performance routes and confidential data clients remain absent', () => {
  const source = fs.readFileSync(adminFile('AdminNavigator.jsx'), 'utf8')
    + fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'app', 'navigation', 'routeNames.jsx'), 'utf8');
  assert.doesNotMatch(source, /ADMIN_PERFORMANCE|PerformanceDashboard|PerformanceCycle|GoalReview|EmployeeGoal|Appraisal/);
});

test('Phase 6B exit workflow routes, API calls, and mutations remain absent', () => {
  const source = fs.readFileSync(adminFile('AdminNavigator.jsx'), 'utf8')
    + fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'app', 'navigation', 'routeNames.jsx'), 'utf8');
  assert.doesNotMatch(source, /ADMIN_RESIGNATION|ADMIN_CLEARANCE|ADMIN_EXIT_INTERVIEW/);
  for (const filename of fs.readdirSync(path.resolve(__dirname, '..'))) {
    if (!/\.(js|jsx)$/.test(filename)) continue;
    const content = fs.readFileSync(adminFile(filename), 'utf8');
    assert.doesNotMatch(content, /\/api\/(EmployeeResignation|EmployeeClearance|ExitInterview)/);
  }
});

test('Phase 6C settlement and Settings routes, aliases, and API calls remain absent', () => {
  const navigator = fs.readFileSync(adminFile('AdminNavigator.jsx'), 'utf8');
  const routes = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'app', 'navigation', 'routeNames.jsx'), 'utf8');
  assert.doesNotMatch(navigator + routes, /ADMIN_(SETTLEMENT|SETTINGS)/);
  for (const filename of fs.readdirSync(path.resolve(__dirname, '..'))) {
    if (!/\.(js|jsx)$/.test(filename)) continue;
    const content = fs.readFileSync(adminFile(filename), 'utf8');
    assert.doesNotMatch(content, /\/api\/(FullFinalSettlement|Settings)/);
  }
});

test('backend risk record documents every Phase 6 blocker and no client security claim', () => {
  const risks = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', '..', 'docs', 'mobile-admin-phase-0-backend-risks.md'), 'utf8');
  for (const heading of [
    'Performance Management',
    'Employee Resignations',
    'Employee Clearance',
    'Exit Interviews',
    'Full & Final Settlement',
    'Settings',
  ]) {
    assert.match(risks, new RegExp(`\\*\\*${heading}:\\*\\*`));
  }
  assert.match(risks, /does not alias these permissions/);
  assert.match(risks, /No Phase 6 totals, ratings, dates, statuses, financial values/);
});
