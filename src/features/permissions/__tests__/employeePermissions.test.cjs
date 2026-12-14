const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

function loadModule(filename, dependencies = {}) {
  const source = fs.readFileSync(filename, 'utf8');
  const code = babel.transformSync(source, {
    filename,
    presets: ['babel-preset-expo'],
  }).code;
  const module = { exports: {} };
  const factory = vm.runInNewContext(
    `(function(require, module, exports) { ${code}\n})`,
    { Array, Boolean, Date, Error, JSON, Map, Number, Object, Set, String }
  );
  factory((request) => dependencies[request] || require(request), module, module.exports);
  return module.exports;
}

function featureFile(name) {
  return path.resolve(__dirname, '..', name);
}

function projectFile(...segments) {
  return path.resolve(__dirname, '..', '..', '..', '..', ...segments);
}

function permission(overrides = {}) {
  return {
    moduleId: 70,
    moduleName: 'User Holidays',
    type: 'User',
    canAccess: true,
    canView: true,
    canAdd: false,
    canEdit: false,
    canDelete: false,
    ...overrides,
  };
}

test('Employee effective permissions use authenticated GET /api/Permission', async () => {
  const calls = [];
  const api = loadModule(featureFile('employeePermissionApi.js'), {
    '../../services/apiClient': {
      apiClient: {
        get: async (...args) => calls.push(args),
      },
    },
  });
  const signal = {};
  await api.getEmployeeEffectivePermissions('employee-token', { signal });
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [[
    '/api/Permission',
    { signal, token: 'employee-token' },
  ]]);
});

test('exact backend permission records normalize with stable module IDs', () => {
  const model = loadModule(featureFile('employeePermissionModel.js'));
  const result = model.normalizeEmployeePermissionResponse([permission()]);
  assert.equal(result.valid, true);
  assert.equal(result.modules[0].moduleId, '70');
  assert.equal(result.modules[0].moduleName, 'User Holidays');
  assert.equal(result.modules[0].canView, true);
});

test('Holidays CanView true grants the canonical Employee module', () => {
  const model = loadModule(featureFile('employeePermissionModel.js'));
  const result = model.normalizeEmployeePermissionResponse([permission()]);
  assert.equal(model.hasEmployeeModuleAction(result.modules, 'User Holidays', 'view'), true);
});

test('Holidays CanView false denies the module even when CanAccess is true', () => {
  const model = loadModule(featureFile('employeePermissionModel.js'));
  const result = model.normalizeEmployeePermissionResponse([permission({ canView: false })]);
  assert.equal(model.hasEmployeeModuleAction(result.modules, 'User Holidays', 'view'), false);
});

test('Holidays CanAccess false denies the module even when CanView is true', () => {
  const model = loadModule(featureFile('employeePermissionModel.js'));
  const result = model.normalizeEmployeePermissionResponse([permission({ canAccess: false })]);
  assert.equal(model.hasEmployeeModuleAction(result.modules, 'User Holidays', 'view'), false);
});

test('missing Holidays permission denies access', () => {
  const model = loadModule(featureFile('employeePermissionModel.js'));
  assert.equal(model.hasEmployeeModuleAction([], 'User Holidays', 'view'), false);
});

test('malformed or missing action values fail the complete response closed', () => {
  const model = loadModule(featureFile('employeePermissionModel.js'));
  const missing = permission();
  delete missing.canView;
  assert.equal(model.normalizeEmployeePermissionResponse([missing]).valid, false);
  assert.equal(model.normalizeEmployeePermissionResponse({ modules: [] }).valid, false);
  assert.equal(model.normalizeEmployeePermissionResponse([permission(), permission()]).valid, false);
});

test('module matching is exact and does not alias Admin Holidays to User Holidays', () => {
  const model = loadModule(featureFile('employeePermissionModel.js'));
  const result = model.normalizeEmployeePermissionResponse([permission({ moduleId: 52, moduleName: 'Holidays' })]);
  assert.equal(model.hasEmployeeModuleAction(result.modules, 'User Holidays', 'view'), false);
  assert.equal(model.hasEmployeeModuleAction(result.modules, 'Holidays', 'view'), true);
});

test('Employee sessions create permission keys while Admin sessions do not', () => {
  const lifecycle = loadModule(featureFile('employeePermissionLifecycle.js'), {
    '../auth/accountTypes': { ACCOUNT_TYPES: { EMPLOYEE: 'Employee', ADMIN: 'Admin' } },
  });
  assert.equal(lifecycle.createEmployeePermissionSessionKey('Employee', 'token'), 'Employee:token');
  assert.equal(lifecycle.createEmployeePermissionSessionKey('Admin', 'token'), '');
  assert.equal(lifecycle.createEmployeePermissionSessionKey('Employee', ''), '');
});

test('stale, switched-session and aborted permission responses are rejected', () => {
  const lifecycle = loadModule(featureFile('employeePermissionLifecycle.js'), {
    '../auth/accountTypes': { ACCOUNT_TYPES: { EMPLOYEE: 'Employee', ADMIN: 'Admin' } },
  });
  const base = {
    requestId: 2,
    currentRequestId: 2,
    sessionKey: 'Employee:a',
    currentSessionKey: 'Employee:a',
  };
  assert.equal(lifecycle.isCurrentEmployeePermissionRequest(base), true);
  assert.equal(lifecycle.isCurrentEmployeePermissionRequest({ ...base, currentRequestId: 3 }), false);
  assert.equal(lifecycle.isCurrentEmployeePermissionRequest({ ...base, currentSessionKey: 'Employee:b' }), false);
  assert.equal(lifecycle.isCurrentEmployeePermissionRequest({ ...base, aborted: true }), false);
});

test('foreground refresh uses a bounded stale interval rather than polling', () => {
  const lifecycle = loadModule(featureFile('employeePermissionLifecycle.js'), {
    '../auth/accountTypes': { ACCOUNT_TYPES: { EMPLOYEE: 'Employee', ADMIN: 'Admin' } },
  });
  const now = 1_000_000;
  assert.equal(lifecycle.shouldRefreshEmployeePermissions(0, now), true);
  assert.equal(lifecycle.shouldRefreshEmployeePermissions(now - 60_000, now), false);
  assert.equal(lifecycle.shouldRefreshEmployeePermissions(now - 300_000, now), true);
});

test('canonical route map protects Holidays and all verified optional Employee routes', () => {
  const ROUTES = {
    EDIT_EMPLOYEE: 'EditEmployee',
    MY_HOLIDAYS: 'MyHolidays',
    MY_ATTENDANCE: 'MyAttendance',
    EMPLOYEE_LEAVES: 'EmployeeLeaves',
    PAYSLIP: 'Payslip',
    MY_TICKETS: 'MyTickets',
    TEAMS_FLOW: 'TeamsFlow',
    TEAMS: 'Teams',
    TEAM_DETAILS: 'TeamDetails',
    NOTIFICATIONS: 'Notifications',
  };
  const policy = loadModule(featureFile('employeePermissionPolicy.js'), {
    '../../app/navigation/routeNames': { ROUTES },
  });
  assert.equal(policy.getEmployeeRouteModule('MyHolidays'), 'User Holidays');
  assert.equal(policy.getEmployeeRouteModule('MyAttendance'), 'User Attendance');
  assert.equal(policy.getEmployeeRouteModule('EmployeeLeaves'), 'User Leave Management');
  assert.equal(policy.getEmployeeRouteModule('Profile'), null);
});

test('permission loading and failure expose no optional modules', () => {
  const contextSource = fs.readFileSync(featureFile('EmployeePermissionContext.jsx'), 'utf8');
  assert.match(contextSource, /setState\(\{\s*modules: \[\],\s*isLoading: true/);
  assert.match(contextSource, /setState\(\{\s*modules: \[\],\s*isLoading: false,\s*error:/);
  assert.match(contextSource, /state\.sessionKey === activeSessionKey/);
});

test('logout and account changes clear permissions and invalidate active requests', () => {
  const contextSource = fs.readFileSync(featureFile('EmployeePermissionContext.jsx'), 'utf8');
  assert.match(contextSource, /requestIdRef\.current \+= 1/);
  assert.match(contextSource, /controllerRef\.current\?\.abort\(\)/);
  assert.match(contextSource, /setState\(createDeniedEmployeePermissionState\(\)\)/);
  assert.match(contextSource, /\[activeSessionKey, clearPermissions, refreshPermissions\]/);
});

test('unauthorized direct routes are gated before their screen component mounts', () => {
  const navigator = fs.readFileSync(projectFile('src', 'app', 'navigation', 'AppTabNavigator.jsx'), 'utf8');
  const gate = fs.readFileSync(featureFile('EmployeePermissionGate.jsx'), 'utf8');
  assert.match(navigator, /ProtectedHolidaysScreen = withEmployeePermission\(MyHolidaysScreen, EMPLOYEE_MODULES\.HOLIDAYS\)/);
  assert.match(navigator, /name=\{ROUTES\.MY_HOLIDAYS\}[\s\S]*component=\{ProtectedHolidaysScreen\}/);
  assert.match(gate, /if \(!canView\(moduleName\)\)/);
  assert.match(gate, /return children/);
});

test('denied Holidays never mounts MyHolidaysScreen and therefore cannot call its API', () => {
  const navigator = fs.readFileSync(projectFile('src', 'app', 'navigation', 'AppTabNavigator.jsx'), 'utf8');
  const holidays = fs.readFileSync(projectFile('src', 'features', 'holidays', 'MyHolidaysScreen.jsx'), 'utf8');
  assert.match(navigator, /EmployeePermissionGate moduleName=\{moduleName\}/);
  assert.match(holidays, /getHolidays\(token/);
  assert.doesNotMatch(holidays, /EmployeePermissionGate/);
});

test('drawer, tabs and Dashboard Holidays shortcut all enforce the same permission', () => {
  const drawer = fs.readFileSync(projectFile('src', 'shared', 'components', 'AppDrawerContent.jsx'), 'utf8');
  const tabs = fs.readFileSync(projectFile('src', 'shared', 'components', 'FloatingTabBar.jsx'), 'utf8');
  const dashboard = fs.readFileSync(projectFile('src', 'features', 'dashboard', 'DashboardScreen.jsx'), 'utf8');
  assert.match(drawer, /My Holidays'[\s\S]*permission: EMPLOYEE_MODULES\.HOLIDAYS/);
  assert.match(drawer, /item\.permission && !canView\(item\.permission\)/);
  assert.match(tabs, /getEmployeeRouteModule\(route\.name\)/);
  assert.match(tabs, /!moduleName \|\| canView\(moduleName\)/);
  assert.match(dashboard, /if \(!canView\(EMPLOYEE_MODULES\.HOLIDAYS\)\) return null/);
});

test('notification navigation cannot bypass Employee module denial', () => {
  const manager = fs.readFileSync(projectFile('src', 'features', 'notifications', 'PushNotificationManager.jsx'), 'utf8');
  const header = fs.readFileSync(projectFile('src', 'shared', 'components', 'AppHeader.jsx'), 'utf8');
  assert.match(manager, /if \(!canView\(EMPLOYEE_MODULES\.TEAMS\)\)/);
  assert.match(manager, /navigationStatus: 'Permission denied'/);
  assert.match(header, /showNotificationButton && canViewNotifications/);
});

test('Employee and Admin permission providers remain separate', () => {
  const app = fs.readFileSync(projectFile('App.jsx'), 'utf8');
  const employeeContext = fs.readFileSync(featureFile('EmployeePermissionContext.jsx'), 'utf8');
  const adminContext = fs.readFileSync(projectFile('src', 'features', 'admin', 'AdminPermissionContext.jsx'), 'utf8');
  assert.match(app, /<EmployeePermissionProvider>[\s\S]*<AdminPermissionProvider>/);
  assert.doesNotMatch(employeeContext, /AdminPermissionContext|allowed-modules/);
  assert.match(adminContext, /getAdminAllowedModules/);
});
