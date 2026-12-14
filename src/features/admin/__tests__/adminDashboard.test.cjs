const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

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
      AbortController,
      Array,
      Boolean,
      Date,
      Error,
      Intl,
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

function adminFile(name) {
  return path.resolve(__dirname, '..', name);
}

test('Admin dashboard API uses centralized authenticated GET endpoints', async () => {
  const calls = [];
  const api = loadModule(adminFile('adminDashboardApi.js'), {
    '../../services/apiClient': {
      apiClient: {
        get: async (...args) => {
          calls.push(args);
          return {};
        },
      },
    },
  });
  const signal = new AbortController().signal;

  await api.getAdminDashboardOverview('admin-token', { signal });
  await api.getAdminAttendanceOverview('admin-token', { signal });
  await api.getAdminUpcomingBirthdays('admin-token', { signal });

  assert.deepEqual(
    calls.map(([endpoint]) => endpoint),
    [
      '/api/dashboard',
      '/api/Attendance/admin-dashboard-overview',
      '/api/Employees/upcoming-birthdays',
    ]
  );
  assert.equal(calls.every(([, options]) => options.token === 'admin-token'), true);
  assert.equal(calls.every(([, options]) => options.signal === signal), true);
});

test('dashboard normalization uses exact EMS fields and preserves zero', () => {
  const model = loadModule(adminFile('adminDashboardModel.js'));
  const result = model.normalizeAdminDashboardResponse({
    totalEmployees: 0,
    totalDepartments: 0,
    activeProjects: 0,
    attendancePercentage: 0,
    recentActivities: [],
    upcomingHolidays: [],
  });

  assert.equal(result.valid, true);
  assert.equal(result.data.totalEmployees, 0);
  assert.equal(result.data.attendancePercentage, 0);
  assert.deepEqual(result.data.recentActivities, []);
});

test('missing dashboard values remain unavailable instead of becoming zero', () => {
  const model = loadModule(adminFile('adminDashboardModel.js'));
  const result = model.normalizeAdminDashboardResponse({
    totalEmployees: 12,
  });

  assert.equal(result.valid, true);
  assert.equal(result.data.totalEmployees, 12);
  assert.equal(result.data.totalDepartments, null);
  assert.equal(result.data.activeProjects, null);
  assert.equal(result.data.upcomingHolidays, null);
});

test('malformed dashboard and attendance responses fail closed', () => {
  const model = loadModule(adminFile('adminDashboardModel.js'));

  assert.equal(model.normalizeAdminDashboardResponse([]).valid, false);
  assert.equal(model.normalizeAdminDashboardResponse({ totalEmployees: '12' }).valid, false);
  assert.equal(model.normalizeAdminDashboardResponse({ unknown: 1 }).valid, false);
  assert.equal(model.normalizeAdminAttendanceResponse({ present: '4' }).valid, false);
  assert.equal(model.normalizeAdminAttendanceResponse(null).valid, false);
});

test('attendance uses exact authoritative fields and computes a present rate only from valid inputs', () => {
  const model = loadModule(adminFile('adminDashboardModel.js'));
  const result = model.normalizeAdminAttendanceResponse({
    totalEmployees: 10,
    present: 6,
    late: 1,
    onLeave: 2,
    absent: 1,
  });

  assert.equal(result.valid, true);
  assert.equal(result.data.onLeave, 2);
  assert.equal(model.calculatePresentPercentage(result.data), 60);
  assert.equal(model.calculatePresentPercentage({ totalEmployees: 0, present: 0 }), 0);
  assert.equal(model.calculatePresentPercentage({ totalEmployees: null, present: 0 }), null);
});

test('birthday normalization distinguishes a valid empty response from failure', () => {
  const model = loadModule(adminFile('adminDashboardModel.js'));
  const empty = model.normalizeAdminBirthdaysResponse([]);
  const populated = model.normalizeAdminBirthdaysResponse([
    {
      employeeId: 'P310',
      employeeName: 'Nakka Sai Sarath',
      birthday: 'Dec 14',
      daysRemaining: 0,
    },
  ]);

  assert.equal(empty.valid, true);
  assert.deepEqual(empty.data, []);
  assert.equal(populated.valid, true);
  assert.equal(populated.data[0].daysRemaining, 0);
  assert.equal(model.normalizeAdminBirthdaysResponse({ data: [] }).valid, false);
});

test('server date-only values are formatted without UTC day shifting', () => {
  const model = loadModule(adminFile('adminDashboardModel.js'));
  assert.equal(model.formatAuthoritativeDate('2027-01-01T00:00:00', 'en-US'), 'Jan 1');
  assert.equal(model.formatAuthoritativeDate('Jan 02', 'en-US'), 'Jan 02');
});

test('only a verified Admin session creates a dashboard identity', () => {
  const lifecycle = loadModule(adminFile('adminDashboardLifecycle.js'), {
    '../auth/accountTypes': {
      ACCOUNT_TYPES: { ADMIN: 'Admin', EMPLOYEE: 'Employee' },
    },
  });

  assert.equal(
    lifecycle.getAdminDashboardIdentity('Employee', 'token', { id: 7 }),
    null
  );
  assert.equal(
    lifecycle.getAdminDashboardIdentity('Admin', '', { id: 7 }),
    null
  );
  assert.equal(
    JSON.stringify(lifecycle.getAdminDashboardIdentity('Admin', 'token', {
      id: 7,
      organizationId: 4,
    })),
    JSON.stringify({ adminId: '7', organizationId: '4' })
  );
});

test('tenant-sensitive overview requires a verified organization scope', () => {
  const lifecycle = loadModule(adminFile('adminDashboardLifecycle.js'), {
    '../auth/accountTypes': {
      ACCOUNT_TYPES: { ADMIN: 'Admin', EMPLOYEE: 'Employee' },
    },
  });

  assert.equal(lifecycle.hasOrganizationDashboardScope({ organizationId: '4' }), true);
  assert.equal(lifecycle.hasOrganizationDashboardScope({ organizationId: '' }), false);
  assert.equal(lifecycle.hasOrganizationDashboardScope({ organizationId: '0' }), false);
});

test('request gate blocks duplicate refreshes and rejects stale Admin results', () => {
  const lifecycle = loadModule(adminFile('adminDashboardLifecycle.js'), {
    '../auth/accountTypes': {
      ACCOUNT_TYPES: { ADMIN: 'Admin', EMPLOYEE: 'Employee' },
    },
  });
  const inFlightRef = { current: null };
  const requestIdRef = { current: 0 };
  const first = lifecycle.claimAdminDashboardRequest(inFlightRef, requestIdRef, '7:4:token-a');
  const duplicate = lifecycle.claimAdminDashboardRequest(inFlightRef, requestIdRef, '7:4:token-a');

  assert.equal(first.id, 1);
  assert.equal(duplicate, null);
  assert.equal(
    lifecycle.isCurrentAdminDashboardRequest(
      inFlightRef,
      requestIdRef,
      first,
      '8:4:token-b'
    ),
    false
  );
  lifecycle.invalidateAdminDashboardRequests(inFlightRef, requestIdRef);
  assert.equal(
    lifecycle.isCurrentAdminDashboardRequest(
      inFlightRef,
      requestIdRef,
      first,
      '7:4:token-a'
    ),
    false
  );
});

test('independent request results preserve partial dashboard success', () => {
  const model = loadModule(adminFile('adminDashboardModel.js'));
  const jobs = [
    {
      key: 'attendance',
      normalize: model.normalizeAdminAttendanceResponse,
      malformedMessage: 'bad attendance',
      errorMessage: () => 'attendance failed',
    },
    {
      key: 'birthdays',
      normalize: model.normalizeAdminBirthdaysResponse,
      malformedMessage: 'bad birthdays',
      errorMessage: () => 'birthdays failed',
    },
  ];
  const result = model.mergeAdminDashboardSettledResults(
    {
      data: { overview: null, attendance: null, birthdays: null },
      errors: { overview: '', attendance: '', birthdays: '' },
    },
    jobs,
    [
      {
        status: 'fulfilled',
        value: { totalEmployees: 2, present: 1, late: 0, onLeave: 0, absent: 1 },
      },
      { status: 'rejected', reason: new Error('offline') },
    ]
  );

  assert.equal(result.data.attendance.present, 1);
  assert.equal(result.data.birthdays, null);
  assert.equal(result.errors.birthdays, 'birthdays failed');
  assert.equal(model.isDashboardSnapshotUseful(result.data), true);
});

test('optional empty birthdays do not hide total required-request failure', () => {
  const model = loadModule(adminFile('adminDashboardModel.js'));
  assert.equal(model.isDashboardSnapshotUseful({
    overview: null,
    attendance: null,
    birthdays: [],
  }), false);
});

test('failed pull refresh can preserve same-session data while reporting the error', () => {
  const model = loadModule(adminFile('adminDashboardModel.js'));
  const previousAttendance = {
    totalEmployees: 2,
    present: 2,
    late: 0,
    onLeave: 0,
    absent: 0,
  };
  const result = model.mergeAdminDashboardSettledResults(
    {
      data: { attendance: previousAttendance },
      errors: { attendance: '' },
    },
    [{
      key: 'attendance',
      normalize: model.normalizeAdminAttendanceResponse,
      malformedMessage: 'bad',
      errorMessage: () => 'offline',
    }],
    [{ status: 'rejected', reason: new Error('offline') }],
    { preserveFailed: true }
  );

  assert.equal(result.data.attendance, previousAttendance);
  assert.equal(result.errors.attendance, 'offline');
});

test('Admin dashboard clears state on logout and keeps unimplemented modules non-interactive', () => {
  const source = fs.readFileSync(adminFile('AdminDashboardScreen.jsx'), 'utf8');
  const moduleRow = source.slice(
    source.indexOf('function ModuleRow'),
    source.indexOf('export default function AdminDashboardScreen')
  );

  assert.equal(source.includes('setState(createInitialState());\n    await logout();'), true);
  assert.equal(source.includes('Promise.allSettled'), true);
  assert.equal(moduleRow.includes('const Container = onPress ? TouchableOpacity : View'), true);
  assert.equal(moduleRow.includes('Coming later'), true);
  assert.equal(source.includes("Roles: ROUTES.ADMIN_ROLES"), true);
  assert.equal(source.includes("'Screen Permissions': ROUTES.ADMIN_PERMISSION_ROLES"), true);
  assert.equal(source.includes("Employees: ROUTES.ADMIN_EMPLOYEES"), true);
  assert.equal(source.includes('IMPLEMENTED_ADMIN_MODULE_ROUTES[module.moduleName]'), true);
});
