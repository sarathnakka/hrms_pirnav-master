const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');

function loadModule(filename, dependencies = {}) {
  const source = fs.readFileSync(filename, 'utf8');
  const code = babel.transformSync(source, { filename, presets: ['babel-preset-expo'] }).code;
  const module = { exports: {} };
  const factory = vm.runInNewContext(`(function(require, module, exports) { ${code}\n})`, {
    Array, Boolean, Date, Error, JSON, Map, Math, Number, Object, Promise, Set, String, URLSearchParams,
  });
  factory((request) => dependencies[request] || require(request), module, module.exports);
  return module.exports;
}

const adminFile = (name) => path.resolve(__dirname, '..', name);
const plain = (value) => JSON.parse(JSON.stringify(value));

test('Phase 3 APIs use exact Admin endpoints and never Employee notification or attendance mutation endpoints', async () => {
  const calls = [];
  const client = { get: async (...args) => calls.push(['get', ...args]), put: async (...args) => calls.push(['put', ...args]) };
  const deps = { '../../services/apiClient': { apiClient: client } };
  const employees = loadModule(adminFile('adminEmployeesApi.js'), deps);
  const attendance = loadModule(adminFile('adminAttendanceApi.js'), deps);
  const leave = loadModule(adminFile('adminLeaveApi.js'), deps);
  const notifications = loadModule(adminFile('adminNotificationsApi.js'), deps);
  await employees.getAdminEmployees('t');
  await employees.getAdminEmployeeDetails('t', 'P/310');
  await attendance.getAdminAttendance('t', { date: '2026-12-14', status: 'Late', search: 'Sai' });
  await leave.getAdminLeaveRequests('t');
  await leave.getAdminWfhRequests('t');
  await leave.updateAdminLeaveStatus('t', 3, 'ApproveAsLeave', 'Ok');
  await leave.updateAdminWfhStatus('t', 4, 'Reject', 'No');
  await notifications.getAdminNotifications('t');
  await notifications.markAdminNotificationRead('t', 8);
  await notifications.markAllAdminNotificationsRead('t');
  const endpoints = calls.map((call) => call[1]);
  assert.deepEqual(endpoints, [
    '/api/Employees', '/api/EmployeeFullDetail/P%2F310',
    '/api/Attendance/today?date=2026-12-14&status=Late&search=Sai',
    '/api/EmployeeLeave/all', '/api/EmployeeLeave/all-wfh',
    '/api/EmployeeLeave/approve-reject/3?status=ApproveAsLeave&approvalRemark=Ok',
    '/api/EmployeeLeave/update-wfh-status/4?status=Reject&approvalRemark=No',
    '/api/admin-notifications', '/api/admin-notifications/read/8', '/api/admin-notifications/read-all',
  ]);
  assert.equal(endpoints.some((endpoint) => endpoint.includes('user-notifications')), false);
  assert.equal(endpoints.some((endpoint) => endpoint.includes('/checkin') || endpoint.includes('/checkout')), false);
});

test('employee list normalizes verified fields, supports filters and bounded pagination', () => {
  const model = loadModule(adminFile('adminEmployeesModel.js'));
  const result = model.normalizeAdminEmployeesResponse([
    { employee_Id: 'P1', firstName: 'A', lastName: 'One', email: 'a@x', department: 'IT', role: 'Dev', status: 'Active' },
    { employeeId: 'P2', name: 'B Two', department: 'HR', roleName: 'HR', Status: 'Inactive' },
  ]);
  assert.equal(result.valid, true);
  assert.equal(result.employees[0].fullName, 'A One');
  assert.deepEqual(plain(model.filterAdminEmployees(result.employees, { search: 'p2', status: 'Inactive', department: 'HR', role: 'HR' }).map((item) => item.employeeId)), ['P2']);
  assert.equal(model.paginateAdminCollection(Array.from({ length: 25 }), 2).items.length, 12);
});

test('employee details whitelist excludes sensitive aggregate sections and missing fields stay unavailable', () => {
  const model = loadModule(adminFile('adminEmployeesModel.js'));
  const result = model.normalizeAdminEmployeeDetails({
    employee: { employee_Id: 'P1', name: 'A' },
    bankDetails: { accountNumber: 'secret' }, personalInfo: { governmentId: 'secret' }, documents: ['secret'],
  });
  assert.equal(result.valid, true);
  assert.equal(result.details.email, '');
  assert.equal(Object.hasOwn(result.details, 'bankDetails'), false);
  assert.equal(JSON.stringify(result.details).includes('secret'), false);
});

test('attendance preserves zero minutes, leaves missing values unavailable, and uses local date format', () => {
  const model = loadModule(adminFile('adminAttendanceModel.js'));
  const records = model.normalizeAdminAttendanceResponse([
    { employeeId: 'P1', employeeName: 'A', status: 'Present', workingMinutes: 0 },
    { employeeId: 'P2', employeeName: 'B', status: 'Absent' },
  ]).records;
  assert.equal(records[0].workingDuration, '0 min');
  assert.equal(records[1].workingDuration, '');
  assert.deepEqual(plain(model.summarizeAttendance(records)), { total: 2, present: 1, absent: 1, late: 0, onLeave: 0 });
  assert.equal(model.getLocalDateInput(new Date(2026, 11, 14)), '2026-12-14');
});

test('Leave and WFH remain distinct and only pending requests can mutate with CanEdit', () => {
  const model = loadModule(adminFile('adminLeaveModel.js'));
  const leave = model.normalizeAdminRequest({ Id: 1, Status: 'Pending' }, 'Leave');
  const wfh = model.normalizeAdminRequest({ Id: 2, Status: 'Approved' }, 'WFH');
  assert.equal(leave.requestType, 'Leave');
  assert.equal(wfh.requestType, 'WFH');
  assert.equal(model.canMutateRequest(leave, true), true);
  assert.equal(model.canMutateRequest(leave, false), false);
  assert.equal(model.canMutateRequest(wfh, true), false);
  assert.equal(model.getRequestStatusGroup('Approved By Admin'), 'Approved');
  assert.equal(model.getRequestStatusGroup('Rejected By Admin'), 'Rejected');
});

test('Admin notification normalization derives unread state from tenant-safe list and routes only with permission', () => {
  const model = loadModule(adminFile('adminNotificationsModel.js'));
  const result = model.normalizeAdminNotificationsResponse([{ Id: 7, Title: 'Leave request', Message: 'Review', IsRead: false }]);
  assert.equal(result.valid, true);
  assert.equal(result.notifications[0].isRead, false);
  assert.equal(model.getSafeAdminNotificationTarget({ type: 'Leave' }, (name) => name === 'Leave Management'), 'AdminLeave');
  assert.equal(model.getSafeAdminNotificationTarget({ type: 'Leave' }, () => false), '');
});

test('all Phase 3 routes and screens are guarded by exact canonical module names', () => {
  const navigator = fs.readFileSync(adminFile('AdminNavigator.jsx'), 'utf8');
  const employees = fs.readFileSync(adminFile('AdminEmployeesScreens.jsx'), 'utf8');
  const attendance = fs.readFileSync(adminFile('AdminAttendanceScreen.jsx'), 'utf8');
  const leave = fs.readFileSync(adminFile('AdminLeaveScreen.jsx'), 'utf8');
  const notifications = fs.readFileSync(adminFile('AdminNotificationsScreen.jsx'), 'utf8');
  assert.match(navigator, /ADMIN_EMPLOYEES/);
  assert.match(navigator, /ADMIN_EMPLOYEE_DETAILS/);
  assert.match(navigator, /guardedScreen\(AdminEmployeesScreen, ADMIN_EMPLOYEES_MODULE\)/);
  assert.match(navigator, /guardedScreen\(AdminEmployeeDetailsScreen, ADMIN_EMPLOYEES_MODULE\)/);
  assert.match(navigator, /guardedScreen\(AdminAttendanceScreen, ADMIN_ATTENDANCE_MODULE\)/);
  assert.match(navigator, /guardedScreen\(AdminLeaveScreen, ADMIN_LEAVE_MODULE\)/);
  assert.match(navigator, /guardedScreen\(AdminNotificationsScreen, ADMIN_NOTIFICATIONS_MODULE\)/);
  assert.match(employees, /AdminModuleGuard moduleName=\{ADMIN_EMPLOYEES_MODULE\}/);
  assert.match(attendance, /AdminModuleGuard moduleName=\{ADMIN_ATTENDANCE_MODULE\}/);
  assert.match(leave, /AdminModuleGuard moduleName=\{ADMIN_LEAVE_MODULE\}/);
  assert.match(notifications, /AdminModuleGuard moduleName=\{ADMIN_NOTIFICATIONS_MODULE\}/);
  assert.match(leave, /canEdit\(ADMIN_LEAVE_MODULE\)/);
  assert.match(notifications, /canEdit\(ADMIN_NOTIFICATIONS_MODULE\)/);
});

test('request lifecycle clears on identity changes and rejects stale responses', () => {
  for (const name of ['AdminEmployeesScreens.jsx', 'AdminAttendanceScreen.jsx', 'AdminLeaveScreen.jsx', 'AdminNotificationsScreen.jsx']) {
    const source = fs.readFileSync(adminFile(name), 'utf8');
    assert.match(source, /requestRef\.current/);
    assert.match(source, /identity/);
    assert.match(source, /requestRef\.current !== requestId|requestRef\.current === requestId/);
  }
});

test('notification count endpoint and attendance biometric fields remain intentionally unused', () => {
  const notificationApi = fs.readFileSync(adminFile('adminNotificationsApi.js'), 'utf8');
  const attendanceApi = fs.readFileSync(adminFile('adminAttendanceApi.js'), 'utf8');
  const attendanceScreen = fs.readFileSync(adminFile('AdminAttendanceScreen.jsx'), 'utf8');
  assert.doesNotMatch(notificationApi, /admin-notifications\/count/);
  assert.doesNotMatch(attendanceApi, /selfie|biometric/i);
  assert.doesNotMatch(attendanceScreen, /selfie|biometric/i);
});
