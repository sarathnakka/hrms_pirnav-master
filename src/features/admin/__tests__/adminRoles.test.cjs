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
    { Array, Boolean, Error, JSON, Map, Number, Object, Set, String }
  );
  factory((request) => dependencies[request] || require(request), module, module.exports);
  return module.exports;
}

function adminFile(name) {
  return path.resolve(__dirname, '..', name);
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function permission(moduleId, overrides = {}) {
  return {
    moduleId: String(moduleId),
    moduleName: `Module ${moduleId}`,
    type: 'Screen',
    canAccess: true,
    canView: true,
    canAdd: true,
    canEdit: true,
    canDelete: true,
    ...overrides,
  };
}

test('role API wrappers use exact EMS endpoints, methods, token and abort options', async () => {
  const calls = [];
  const api = loadModule(adminFile('adminRoleApi.js'), {
    '../../services/apiClient': {
      apiClient: {
        get: async (...args) => calls.push(['get', ...args]),
        post: async (...args) => calls.push(['post', ...args]),
      },
    },
  });
  const signal = {};

  await api.getAdminRoles('token', { signal });
  await api.createAdminRole('token', { Name: 'Lead', IsActive: true }, { signal });
  await api.getRolePermissions('token', 'Team Lead', { signal });
  await api.saveRolePermissions('token', { RoleName: 'Team Lead', Modules: [] }, { signal });
  await api.getEmployeesByRole('token', 'Team Lead', { signal });
  await api.getUserPermissions('token', 'P/310', { signal });
  await api.saveUserPermissions('token', { EmployeeId: 'P310', Modules: [] }, { signal });

  assert.deepEqual(calls.map((call) => [call[0], call[1]]), [
    ['get', '/api/Roles'],
    ['post', '/api/Roles'],
    ['get', '/api/RolePermission/Team%20Lead'],
    ['post', '/api/RolePermission/save'],
    ['get', '/api/RolePermission/employees/Team%20Lead'],
    ['get', '/api/UserPermission/P%2F310'],
    ['post', '/api/UserPermission'],
  ]);
  assert.equal(calls.every((call) => call.at(-1).token === 'token'), true);
  assert.equal(calls.every((call) => call.at(-1).signal === signal), true);
});

test('roles normalize exact backend records and preserve valid zero employee counts', () => {
  const model = loadModule(adminFile('adminRoleModel.js'));
  const result = model.normalizeRolesResponse([
    { id: 2, name: 'Manager', isActive: true, usersCount: 0 },
    { id: 1, name: 'Employee', isActive: false, usersCount: 4 },
  ]);

  assert.equal(result.valid, true);
  assert.deepEqual(plain(result.roles.map((role) => ({
    roleId: role.roleId,
    roleName: role.roleName,
    usersCount: role.usersCount,
  }))), [
    { roleId: 2, roleName: 'Manager', usersCount: 0 },
    { roleId: 1, roleName: 'Employee', usersCount: 4 },
  ]);
});

test('missing or malformed role fields fail closed', () => {
  const model = loadModule(adminFile('adminRoleModel.js'));
  assert.equal(model.normalizeRolesResponse({ data: [] }).valid, false);
  assert.equal(model.normalizeRolesResponse([{ id: 1, name: '', isActive: true, usersCount: 0 }]).valid, false);
  assert.equal(model.normalizeRolesResponse([{ id: 1, name: 'Role', isActive: 1, usersCount: 0 }]).valid, false);
  assert.equal(model.normalizeRolesResponse([{ id: 1, name: 'Role', isActive: true }]).valid, false);
});

test('all roles remain read-only when the API omits tenant and system ownership', () => {
  const model = loadModule(adminFile('adminRoleModel.js'));
  const result = model.normalizeRolesResponse([
    { id: 4, name: 'Global', isActive: true, usersCount: 10 },
  ]);
  assert.equal(result.roles[0].systemScope, 'unknown');
  assert.equal(result.roles[0].readOnly, true);
});

test('role names are trimmed, bounded and required', () => {
  const model = loadModule(adminFile('adminRoleModel.js'));
  assert.deepEqual(plain(model.validateRoleName('  Team   Lead  ')), {
    valid: true,
    value: 'Team Lead',
    error: '',
  });
  assert.equal(model.validateRoleName(' ').valid, false);
  assert.equal(model.validateRoleName('x'.repeat(81)).valid, false);
});

test('permission records preserve module IDs and missing actions default to false', () => {
  const model = loadModule(adminFile('adminRoleModel.js'));
  const result = model.normalizePermissionResponse([
    { moduleId: 55, moduleName: 'Roles', type: 'Screen', canView: true },
  ]);
  assert.equal(result.valid, true);
  assert.equal(result.permissions[0].moduleId, '55');
  assert.equal(result.permissions[0].canView, true);
  assert.equal(result.permissions[0].canAdd, false);
  assert.equal(result.permissions[0].canEdit, false);
  assert.equal(result.permissions[0].canDelete, false);
  assert.equal(result.permissions[0].canAccess, false);
});

test('duplicate and malformed permission records deny the complete response', () => {
  const model = loadModule(adminFile('adminRoleModel.js'));
  assert.equal(model.normalizePermissionResponse([{ moduleId: 1, moduleName: '' }]).valid, false);
  assert.equal(model.normalizePermissionResponse([
    { moduleId: 1, moduleName: 'One' },
    { moduleId: 1, moduleName: 'Duplicate' },
  ]).valid, false);
  assert.equal(model.normalizePermissionResponse(null).valid, false);
});

test('Admin ceiling disables every unavailable role action without mutating input', () => {
  const model = loadModule(adminFile('adminRoleModel.js'));
  const input = [permission(55)];
  const ceiling = [permission(55, { canAdd: false, canDelete: false })];
  const result = model.applyAdminCeiling(input, ceiling);

  assert.equal(result[0].canView, true);
  assert.equal(result[0].canAdd, false);
  assert.equal(result[0].canEdit, true);
  assert.equal(result[0].canDelete, false);
  assert.equal(input[0].canAdd, true);
});

test('a toggle cannot enable an action above the Admin ceiling', () => {
  const model = loadModule(adminFile('adminRoleModel.js'));
  const current = [permission(55, { canDelete: false })];
  const ceiling = [permission(55, { canDelete: false })];
  const blocked = model.updatePermissionAction(current, ceiling, 55, 'canDelete', true);
  assert.equal(blocked[0].canDelete, false);
});

test('no unverified CanView dependency is invented', () => {
  const model = loadModule(adminFile('adminRoleModel.js'));
  const current = [permission(55)];
  const updated = model.updatePermissionAction(current, [permission(55)], 55, 'canView', false);
  assert.equal(updated[0].canView, false);
  assert.equal(updated[0].canEdit, true);
  assert.equal(updated[0].canAccess, true);
});

test('role save payload matches exact DTO capitalization and Admin-capped values', () => {
  const model = loadModule(adminFile('adminRoleModel.js'));
  const payload = model.buildRolePermissionPayload(
    ' Team Lead ',
    [permission(55)],
    [permission(55, { canDelete: false })]
  );
  assert.deepEqual(plain(payload), {
    RoleName: 'Team Lead',
    Modules: [{
      ModuleId: 55,
      CanView: true,
      CanAdd: true,
      CanEdit: true,
      CanDelete: false,
      CanAccess: true,
    }],
  });
});

test('effective permissions are Admin AND Role AND individual restriction', () => {
  const model = loadModule(adminFile('adminRoleModel.js'));
  const result = model.calculateEffectivePermissions(
    [permission(55, { canDelete: false })],
    [permission(55, { canAdd: false })],
    [permission(55, { canEdit: false })]
  );
  assert.deepEqual(plain({
    canView: result[0].canView,
    canAdd: result[0].canAdd,
    canEdit: result[0].canEdit,
    canDelete: result[0].canDelete,
    canAccess: result[0].canAccess,
  }), {
    canView: true,
    canAdd: false,
    canEdit: false,
    canDelete: false,
    canAccess: true,
  });
});

test('missing individual or Admin permission denies access', () => {
  const model = loadModule(adminFile('adminRoleModel.js'));
  assert.equal(model.calculateEffectivePermissions([permission(55)], [permission(55)], [])[0].canView, false);
  assert.equal(model.calculateEffectivePermissions([], [permission(55)], [permission(55)])[0].canView, false);
});

test('individual save payload cannot exceed Role or Admin actions', () => {
  const model = loadModule(adminFile('adminRoleModel.js'));
  const payload = model.buildUserPermissionPayload(
    'P310',
    [permission(55)],
    [permission(55, { canEdit: false })],
    [permission(55, { canDelete: false })]
  );
  assert.deepEqual(plain(payload.Modules[0]), {
    ModuleId: 55,
    CanView: true,
    CanAdd: true,
    CanEdit: false,
    CanDelete: false,
    CanAccess: true,
  });
});

test('Face Identity module IDs remain grouped without losing child records', () => {
  const model = loadModule(adminFile('adminRoleModel.js'));
  const groups = model.groupPermissionRows([
    permission(81, { moduleName: 'Face Identity' }),
    permission(82, { moduleName: 'View Faces' }),
    permission(55, { moduleName: 'Roles', type: 'Administration' }),
  ]);
  const face = groups.find((group) => group.label === 'Face Identity');
  assert.deepEqual(plain(face.items.map((item) => item.moduleId)), ['81', '82']);
});

test('employee-by-role normalization uses exact fields and rejects incomplete records', () => {
  const model = loadModule(adminFile('adminRoleModel.js'));
  const valid = model.normalizeRoleEmployeesResponse([
    { employee_Id: 'P310', employeeName: 'Sarath', role: 'Employee', status: 'Active' },
  ]);
  assert.equal(valid.valid, true);
  assert.equal(valid.employees[0].employeeId, 'P310');
  assert.equal(model.normalizeRoleEmployeesResponse([{ employeeName: 'Sarath', role: 'Employee' }]).valid, false);
});

test('mutation lock rejects duplicate taps until released', () => {
  const model = loadModule(adminFile('adminRoleModel.js'));
  const lock = { current: false };
  assert.equal(model.claimMutation(lock), true);
  assert.equal(model.claimMutation(lock), false);
  model.releaseMutation(lock);
  assert.equal(model.claimMutation(lock), true);
});

test('permission equality tracks unsaved action changes', () => {
  const model = loadModule(adminFile('adminRoleModel.js'));
  assert.equal(model.arePermissionSetsEqual([permission(55)], [permission(55)]), true);
  assert.equal(model.arePermissionSetsEqual([permission(55)], [permission(55, { canEdit: false })]), false);
});

test('Phase 2 screens fail closed, require matching actions and re-fetch after saves', () => {
  const source = fs.readFileSync(adminFile('AdminRoleScreens.jsx'), 'utf8');
  assert.match(source, /permissions\.canView\(requiredModule\)/);
  assert.match(source, /permissions\.canAdd\(ADMIN_MODULE_NAMES\.ROLES\)/);
  assert.match(source, /admin\.canEdit\(ADMIN_MODULE_NAMES\.SCREEN_PERMISSIONS\)/);
  assert.match(source, /if \(!allowed\)/);
  assert.match(source, /await saveRolePermissions[\s\S]*await load\(\)/);
  assert.match(source, /await saveUserPermissions[\s\S]*await load\(\)/);
  assert.match(source, /navigation\.addListener\('beforeRemove'/);
  assert.doesNotMatch(source, /deleteAdminRole|updateAdminRole/);
});

test('selected permission data clears on role or employee changes and stale requests are ignored', () => {
  const source = fs.readFileSync(adminFile('AdminRoleScreens.jsx'), 'utf8');
  assert.match(source, /setPermissions\(\[\]\);\s*setOriginal\(\[\]\)/);
  assert.match(source, /setRolePermissions\(\[\]\);\s*setEffective\(\[\]\);\s*setOriginal\(\[\]\)/);
  assert.match(source, /requestRef\.current === requestId/g);
});

test('dashboard preserves Phase 2 and exposes implemented Phase 3 launch routes', () => {
  const source = fs.readFileSync(adminFile('AdminDashboardScreen.jsx'), 'utf8');
  assert.match(source, /Roles: ROUTES\.ADMIN_ROLES/);
  assert.match(source, /ROUTES\.ADMIN_ROLES/);
  assert.match(source, /'Screen Permissions': ROUTES\.ADMIN_PERMISSION_ROLES/);
  assert.match(source, /ROUTES\.ADMIN_PERMISSION_ROLES/);
  assert.match(source, /Employees: ROUTES\.ADMIN_EMPLOYEES/);
  assert.match(source, /Attendance: ROUTES\.ADMIN_ATTENDANCE/);
  assert.match(source, /'Leave Management': ROUTES\.ADMIN_LEAVE/);
  assert.match(source, /Notifications: ROUTES\.ADMIN_NOTIFICATIONS/);
  assert.match(source, /Coming later/);
});

test('role edit, delete and reset overrides remain omitted for unsafe or missing contracts', () => {
  const source = fs.readFileSync(adminFile('AdminRoleScreens.jsx'), 'utf8');
  assert.doesNotMatch(source, /Reset to Role defaults/);
  assert.doesNotMatch(source, /Delete role/);
  assert.doesNotMatch(source, /Edit role/);
  assert.match(source, /System ownership is not exposed/);
});
