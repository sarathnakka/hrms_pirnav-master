const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

const ACCOUNT_TYPES = { EMPLOYEE: 'Employee', ADMIN: 'Admin' };

function loadModule(filename, dependencies = {}, globals = {}) {
  const source = fs.readFileSync(filename, 'utf8');
  const code = babel.transformSync(source, {
    filename,
    presets: ['babel-preset-expo'],
  }).code;
  const module = { exports: {} };
  const factory = vm.runInNewContext(
    `(function(require, module, exports) { ${code}\n})`,
    {
      ...globals,
      Array,
      Boolean,
      Date,
      Error,
      JSON,
      Math,
      Number,
      Object,
      Promise,
      String,
    }
  );
  factory((request) => dependencies[request] || require(request), module, module.exports);
  return module.exports;
}

function authFile(name) {
  return path.resolve(__dirname, '..', name);
}

function createJwt(payload) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none' })}.${encode(payload)}.signature`;
}

function normalizeAccountType(value) {
  return Object.values(ACCOUNT_TYPES).find(
    (type) => type.toLowerCase() === String(value || '').trim().toLowerCase()
  ) || null;
}

function loadAuthApi(post = async () => ({})) {
  return loadModule(authFile('authApi.js'), {
    '../../services/apiClient': { apiClient: { post } },
    './accountTypes': { ACCOUNT_TYPES, normalizeAccountType },
    './sessionIdentity': {
      validateAdminIdentity: () => ({ valid: true, user: { id: 7, role: 'Admin' } }),
      validateEmployeeIdentity: () => true,
    },
  });
}

test('Employee is the default account type', () => {
  const accountTypes = loadModule(authFile('accountTypes.js'));
  assert.equal(accountTypes.DEFAULT_ACCOUNT_TYPE, ACCOUNT_TYPES.EMPLOYEE);
});

test('Employee login calls only the Employee endpoint', async () => {
  const calls = [];
  const api = loadModule(authFile('authApi.js'), {
    '../../services/apiClient': {
      apiClient: { post: async (...args) => { calls.push(args); return { token: 'employee-token' }; } },
    },
    './accountTypes': { ACCOUNT_TYPES, normalizeAccountType },
    './sessionIdentity': {
      validateAdminIdentity: () => ({ valid: false }),
      validateEmployeeIdentity: () => true,
    },
  });

  const result = await api.loginEmployee(' employee@example.com ', 'password');
  assert.equal(result.success, true);
  assert.equal(result.accountType, ACCOUNT_TYPES.EMPLOYEE);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], '/api/User/login');
  assert.equal(
    JSON.stringify(calls[0][1]),
    JSON.stringify({ email: 'employee@example.com', password: 'password' })
  );
});

test('Admin login calls only POST /api/Admin/login and never falls back', async () => {
  const calls = [];
  const api = loadModule(authFile('authApi.js'), {
    '../../services/apiClient': {
      apiClient: { post: async (...args) => { calls.push(args); throw Object.assign(new Error('Invalid credentials'), { status: 401 }); } },
    },
    './accountTypes': { ACCOUNT_TYPES, normalizeAccountType },
    './sessionIdentity': {
      validateAdminIdentity: () => ({ valid: false }),
      validateEmployeeIdentity: () => true,
    },
  });

  const result = await api.loginAdmin('admin@example.com', 'password');
  assert.equal(result.success, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], '/api/Admin/login');
});

test('failed Employee login never falls back to Admin login', async () => {
  const calls = [];
  const api = loadModule(authFile('authApi.js'), {
    '../../services/apiClient': {
      apiClient: { post: async (...args) => { calls.push(args); throw new Error('No match'); } },
    },
    './accountTypes': { ACCOUNT_TYPES, normalizeAccountType },
    './sessionIdentity': {
      validateAdminIdentity: () => ({ valid: false }),
      validateEmployeeIdentity: () => true,
    },
  });

  const result = await api.loginEmployee('employee@example.com', 'bad-password');
  assert.equal(result.success, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], '/api/User/login');
});

test('Admin login rejects an unverified Admin response', async () => {
  const api = loadModule(authFile('authApi.js'), {
    '../../services/apiClient': {
      apiClient: { post: async () => ({ token: 'unverified', admin: { Id: 7, Role: 'Employee' } }) },
    },
    './accountTypes': { ACCOUNT_TYPES, normalizeAccountType },
    './sessionIdentity': {
      validateAdminIdentity: () => ({ valid: false, reason: 'The returned identity is not an Admin account.' }),
      validateEmployeeIdentity: () => true,
    },
  });

  const result = await api.loginAdmin('admin@example.com', 'password');
  assert.equal(result.success, false);
  assert.equal(result.status, 403);
});

test('Login screen renders no Employee/Admin account selector', () => {
  const source = fs.readFileSync(authFile('screens/LoginScreen.jsx'), 'utf8');
  assert.equal(source.includes('accountTypeSelector'), false);
  assert.equal(source.includes('accessibilityLabel={`${type} account`}'), false);
  assert.equal(source.includes('Object.values(ACCOUNT_TYPES)'), false);
});

test('unknown email tries Employee first and Employee success stops resolution', async () => {
  const api = loadAuthApi();
  const calls = [];
  const result = await api.loginWithResolvedAccountType('person@example.com', 'password', {
    employeeLogin: async () => {
      calls.push('Employee');
      return { success: true, accountType: ACCOUNT_TYPES.EMPLOYEE };
    },
    adminLogin: async () => {
      calls.push('Admin');
      return { success: true, accountType: ACCOUNT_TYPES.ADMIN };
    },
  });

  assert.equal(result.accountType, ACCOUNT_TYPES.EMPLOYEE);
  assert.equal(JSON.stringify(calls), JSON.stringify(['Employee']));
});

test('confirmed Employee invalid credentials allow one Admin attempt', async () => {
  const api = loadAuthApi();
  assert.equal(api.shouldTryAlternateLogin({ success: false, status: 401, message: 'Invalid credentials.' }), true);
  assert.equal(api.shouldTryAlternateLogin({ success: false, status: 401, message: 'Employee not found.' }), true);
  assert.equal(api.shouldTryAlternateLogin({ success: false, status: 401, message: 'Role not found.' }), false);
  assert.equal(api.shouldTryAlternateLogin({ success: false, status: 400, message: 'Invalid login data.' }), false);
  const calls = [];
  const result = await api.loginWithResolvedAccountType('admin@example.com', 'password', {
    employeeLogin: async () => {
      calls.push('Employee');
      return { success: false, status: 401, message: 'Invalid credentials.' };
    },
    adminLogin: async () => {
      calls.push('Admin');
      return { success: true, accountType: ACCOUNT_TYPES.ADMIN };
    },
  });

  assert.equal(result.accountType, ACCOUNT_TYPES.ADMIN);
  assert.equal(JSON.stringify(calls), JSON.stringify(['Employee', 'Admin']));
});

test('both endpoints rejecting credentials produce one generic error', async () => {
  const api = loadAuthApi();
  let calls = 0;
  const invalid = async () => {
    calls += 1;
    return { success: false, status: 401, message: 'Invalid credentials' };
  };
  const result = await api.loginWithResolvedAccountType('none@example.com', 'password', {
    employeeLogin: invalid,
    adminLogin: invalid,
  });

  assert.equal(calls, 2);
  assert.equal(result.message, 'Invalid email or password.');
});

test('inactive, subscription, network, timeout and server errors forbid fallback', async () => {
  const api = loadAuthApi();
  const blockedFailures = [
    { success: false, status: 401, message: 'Your employee account is inactive. Please contact the HR administrator to activate your account.' },
    { success: false, status: 401, message: 'Subscription expired or inactive.' },
    { success: false, code: 'NETWORK_ERROR', message: 'Network connection was lost.' },
    { success: false, code: 'REQUEST_TIMEOUT', message: 'Request timed out.' },
    { success: false, status: 500, message: 'An error occurred during login.' },
  ];

  for (const failure of blockedFailures) {
    let adminCalls = 0;
    const result = await api.loginWithResolvedAccountType('person@example.com', 'password', {
      employeeLogin: async () => failure,
      adminLogin: async () => {
        adminCalls += 1;
        return { success: true };
      },
    });
    assert.equal(adminCalls, 0);
    assert.equal(result.message, failure.message);
  }
});

test('remembered Admin hint tries Admin first and malformed hints fail safely', async () => {
  const api = loadAuthApi();
  const hintedCalls = [];
  const hinted = await api.loginWithResolvedAccountType('admin@example.com', 'password', {
    preferredAccountType: ACCOUNT_TYPES.ADMIN,
    employeeLogin: async () => {
      hintedCalls.push('Employee');
      return { success: true, accountType: ACCOUNT_TYPES.EMPLOYEE };
    },
    adminLogin: async () => {
      hintedCalls.push('Admin');
      return { success: true, accountType: ACCOUNT_TYPES.ADMIN };
    },
  });
  assert.equal(hinted.accountType, ACCOUNT_TYPES.ADMIN);
  assert.equal(JSON.stringify(hintedCalls), JSON.stringify(['Admin']));

  const malformedCalls = [];
  await api.loginWithResolvedAccountType('person@example.com', 'password', {
    preferredAccountType: 'Root',
    employeeLogin: async () => {
      malformedCalls.push('Employee');
      return { success: true, accountType: ACCOUNT_TYPES.EMPLOYEE };
    },
    adminLogin: async () => {
      malformedCalls.push('Admin');
      return { success: true, accountType: ACCOUNT_TYPES.ADMIN };
    },
  });
  assert.equal(JSON.stringify(malformedCalls), JSON.stringify(['Employee']));
});

test('duplicate Sign In attempts cannot claim a second sequence', () => {
  const attempts = loadModule(authFile('loginAttempt.js'));
  const inFlightRef = { current: false };
  const attemptIdRef = { current: 0 };
  const first = attempts.claimLoginAttempt(inFlightRef, attemptIdRef);
  const second = attempts.claimLoginAttempt(inFlightRef, attemptIdRef);

  assert.equal(first, 1);
  assert.equal(second, null);
  assert.equal(attempts.releaseLoginAttempt(inFlightRef, attemptIdRef, first), true);
  assert.equal(attempts.claimLoginAttempt(inFlightRef, attemptIdRef), 2);
});

test('Admin response and JWT identity must agree', () => {
  const identity = loadModule(authFile('sessionIdentity.js'), {
    './accountTypes': {
      ACCOUNT_TYPES,
      normalizeAccountType: (value) => Object.values(ACCOUNT_TYPES).find(
        (type) => type.toLowerCase() === String(value || '').toLowerCase()
      ) || null,
    },
  }, { atob });
  const token = createJwt({ AdminId: '17', role: 'Admin' });

  assert.equal(identity.validateAdminIdentity(token, {
    admin: { Id: 17, Role: 'Admin', IsActive: true },
  }).valid, true);
  assert.equal(identity.validateAdminIdentity(token, {
    admin: { Id: 18, Role: 'Admin', IsActive: true },
  }).valid, false);
  assert.equal(identity.validateAdminIdentity(
    createJwt({ AdminId: '17', role: 'Employee' }),
    { admin: { Id: 17, Role: 'Admin', IsActive: true } }
  ).valid, false);
});

test('legacy Employee AdminId remains an Employee session', () => {
  const identity = loadModule(authFile('sessionIdentity.js'), {
    './accountTypes': {
      ACCOUNT_TYPES,
      normalizeAccountType: () => null,
    },
  }, { atob });

  assert.equal(
    identity.resolveStoredAccountType(null, { employeeId: 'P310', AdminId: 42 }),
    ACCOUNT_TYPES.EMPLOYEE
  );
  const employeeToken = createJwt({
    EmployeeId: 'P310',
    AdminId: '42',
    role: 'Employee',
  });
  assert.equal(identity.validateEmployeeIdentity(employeeToken, { employeeId: 'P310' }), true);
  assert.equal(identity.validateEmployeeIdentity(employeeToken, { employeeId: 'P999' }), false);
  assert.equal(identity.validateEmployeeIdentity(createJwt({
    AdminId: '42',
    role: 'Admin',
  })), false);
});

test('session routing separates Employee, Admin and invalid sessions', () => {
  const navigation = loadModule(
    path.resolve(__dirname, '..', '..', '..', 'app', 'navigation', 'sessionNavigation.js'),
    {
      '../../features/auth/accountTypes': {
        ACCOUNT_TYPES,
        normalizeAccountType: (value) => Object.values(ACCOUNT_TYPES).find(
          (type) => type === value
        ) || null,
      },
    }
  );

  assert.equal(navigation.getSessionNavigationTarget(true, 'Employee'), 'employee');
  assert.equal(navigation.getSessionNavigationTarget(true, 'Admin'), 'admin');
  assert.equal(navigation.getSessionNavigationTarget(true, 'invalid'), 'login');
  assert.equal(navigation.getSessionNavigationTarget(false, 'Admin'), 'login');
});

test('Admin permissions deny malformed data and filter exact server grants', () => {
  const model = loadModule(
    path.resolve(__dirname, '..', '..', 'admin', 'adminPermissionModel.js')
  );
  assert.equal(model.createDeniedAdminPermissionState().modules.length, 0);
  assert.equal(model.normalizeAdminPermissionResponse({ nope: true }).modules.length, 0);

  const snapshot = model.normalizeAdminPermissionResponse({
    AdminId: 17,
    Modules: [
      { ModuleId: 1, ModuleName: 'Employees', CanAccess: true, CanView: true, CanAdd: false, CanEdit: true, CanDelete: false },
      { ModuleId: 2, ModuleName: 'Payroll', CanAccess: true, CanView: false, CanAdd: true, CanEdit: true, CanDelete: true },
    ],
  });
  assert.equal(snapshot.valid, true);
  assert.equal(
    JSON.stringify(model.getViewableAdminModules(snapshot.modules).map((item) => item.moduleName)),
    JSON.stringify(['Employees'])
  );
  assert.equal(model.hasAdminModuleAction(snapshot.modules, 'Employees', 'view'), true);
  assert.equal(model.hasAdminModuleAction(snapshot.modules, 'Employees', 'add'), false);
  assert.equal(model.hasAdminModuleAction(snapshot.modules, 'employees', 'view'), false);
});

test('Admin sessions skip Employee FCM registration', () => {
  const policy = loadModule(
    path.resolve(__dirname, '..', '..', 'notifications', 'pushSessionPolicy.js'),
    {
      '../auth/accountTypes': {
        ACCOUNT_TYPES,
        normalizeAccountType: (value) => Object.values(ACCOUNT_TYPES).find(
          (type) => type === value
        ) || null,
      },
    }
  );

  assert.equal(policy.shouldInitializeEmployeePush(true, 'Employee'), true);
  assert.equal(policy.shouldInitializeEmployeePush(true, 'Admin'), false);
  assert.equal(policy.shouldInitializeEmployeePush(false, 'Employee'), false);
});

test('session storage persists account type, removes old passwords and clears account state', async () => {
  const store = new Map([
    ['pirnav_remembered_password', 'legacy-plaintext'],
  ]);
  const secureStore = {
    setItemAsync: async (key, value) => store.set(key, value),
    getItemAsync: async (key) => store.get(key) ?? null,
    deleteItemAsync: async (key) => store.delete(key),
  };
  const storage = loadModule(authFile('authStorage.jsx'), {
    'expo-secure-store': secureStore,
    './accountTypes': {
      DEFAULT_ACCOUNT_TYPE: ACCOUNT_TYPES.EMPLOYEE,
      normalizeAccountType: (value) => Object.values(ACCOUNT_TYPES).find((type) => type === value) || null,
    },
    './sessionIdentity': {
      resolveStoredAccountType: (stored, user) => stored || (user && ACCOUNT_TYPES.EMPLOYEE),
    },
  });

  await storage.saveUserSession('token', { id: 7 }, ACCOUNT_TYPES.ADMIN);
  assert.equal(store.get('pirnav_account_type'), ACCOUNT_TYPES.ADMIN);
  await storage.saveRememberedCredentials('Admin@Example.com', ACCOUNT_TYPES.ADMIN);
  assert.equal(store.get('pirnav_remembered_email'), 'admin@example.com');
  assert.equal((await storage.getRememberedCredentials()).accountTypeHint, ACCOUNT_TYPES.ADMIN);
  assert.equal(store.has('pirnav_remembered_password'), false);
  store.set('pirnav_remembered_account_type', 'Root');
  assert.equal((await storage.getRememberedCredentials()).accountTypeHint, null);
  assert.equal(store.has('pirnav_remembered_account_type'), false);
  await storage.clearUserSession();
  assert.equal(store.has('pirnav_access_token'), false);
  assert.equal(store.has('pirnav_account_type'), false);
});
