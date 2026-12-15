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
  const factory = vm.runInNewContext(`(function(require, module, exports) { ${code}\n})`, { Array, Boolean, Date, Error, Intl, JSON, Map, Math, Number, Object, Promise, RegExp, Set, String, URLSearchParams });
  factory((request) => dependencies[request] || require(request), module, module.exports);
  return module.exports;
}

const adminFile = (name) => path.resolve(__dirname, '..', name);
const plain = (value) => JSON.parse(JSON.stringify(value));

test('Phase 5 uses exact authenticated read endpoints and omits unsafe Reports and Letters APIs', async () => {
  const calls = [];
  const api = loadModule(adminFile('adminPhase5Api.js'), { '../../services/apiClient': { apiClient: { get: async (...args) => calls.push(args) } } });
  await api.getAdminPayroll('token');
  await api.getFaceIdentityRegistrations('token', { pageNumber: 2, pageSize: 10 });
  await api.getFaceIdentityRegistration('token', 'P 310');
  await api.getAuditLogs('token', { Page: 3, PageSize: 10, Module: 'Payroll' });
  await api.getAuditLog('token', 7);
  assert.deepEqual(calls.map(([endpoint]) => endpoint), ['/api/PaySlip/recent', '/api/FaceRecognition/registrations?pageNumber=2&pageSize=10', '/api/FaceRecognition/registrations/P%20310', '/api/AuditLogs?Page=3&PageSize=10&Module=Payroll', '/api/AuditLogs/7']);
  assert.equal(calls.every(([, options]) => options.token === 'token'), true);
  const source = fs.readFileSync(adminFile('adminPhase5Api.js'), 'utf8');
  assert.doesNotMatch(source, /apiClient\.(post|put|patch|delete)/);
  assert.doesNotMatch(source, /OfferLetter|RelievingLetter|\/api\/reports/);
});

test('payroll normalization preserves zero and decimal values while missing money stays unavailable', () => {
  const model = loadModule(adminFile('adminPhase5Model.js'));
  const result = model.normalizePayroll([{ Id: 4, EmployeeId: 'P310', Month: 'December', Year: 2026, GrossSalary: 1000.55, TotalDeductions: 0, NetSalary: 1000.55 }]);
  assert.equal(result.valid, true);
  assert.equal(result.items[0].deductions, 0);
  assert.equal(result.items[0].gross, 1000.55);
  assert.equal(result.items[0].ctc, null);
  assert.notEqual(model.formatMoney(0), 'Unavailable');
  assert.equal(model.formatMoney(null), 'Unavailable');
});

test('Admin payslip remains separate from Employee My Payslip and only previews private cached PDFs', () => {
  const apiSource = fs.readFileSync(adminFile('adminPhase5Api.js'), 'utf8');
  const fileSource = fs.readFileSync(adminFile('adminPayrollFiles.js'), 'utf8');
  assert.match(apiSource, /'\/api\/PaySlip\/recent'/);
  assert.doesNotMatch(apiSource, /PaySlip\/my/);
  assert.match(fileSource, /getPayslipPreview/);
  assert.match(fileSource, /application\/pdf/);
  assert.match(fileSource, /20 \* 1024 \* 1024/);
  assert.match(fileSource, /deleteAsync/);
  assert.doesNotMatch(fileSource, /Bearer|token=.*url/i);
  const screenSource = fs.readFileSync(adminFile('AdminPayrollScreen.jsx'), 'utf8');
  assert.match(screenSource, /fileRequestRef\.current !== fileRequestId/);
  assert.match(screenSource, /fileRequestRef\.current === fileRequestId/);
});

test('unsupported payroll salary and generation mutations remain unavailable', () => {
  const combined = fs.readFileSync(adminFile('AdminPayrollScreen.jsx'), 'utf8') + fs.readFileSync(adminFile('adminPhase5Api.js'), 'utf8');
  assert.doesNotMatch(combined, /manual-payslip|EmployeeSalaryStructure|generate-all|send-all-emails|apiClient\.delete/);
  assert.match(combined, /Read-only/);
});

test('Face Identity permissions 81 through 85 remain independent canonical names', () => {
  const model = loadModule(adminFile('adminPhase5Model.js'));
  assert.deepEqual(plain(model.ADMIN_PHASE5_MODULES), {
    PAYROLL: 'Payroll', REPORTS: 'Reports', LETTERS: 'Offer Letters', FACE_IDENTITY: 'Face Identity', FACE_VIEW_FACES: 'Face Identity - View Registered Faces', FACE_REGISTER: 'Face Identity - Register Face', FACE_RE_REGISTER: 'Face Identity - Re-register Face', FACE_HISTORY: 'Face Identity - View Verification History', AUDIT_LOGS: 'Audit Logs',
  });
  assert.equal(new Set(Object.values(model.ADMIN_PHASE5_MODULES).filter((value) => value.startsWith('Face Identity'))).size, 5);
});

test('Face Identity mobile surface is read-only and never requests image, history, location, or attendance', () => {
  const source = fs.readFileSync(adminFile('AdminFaceIdentityScreen.jsx'), 'utf8') + fs.readFileSync(adminFile('adminPhase5Api.js'), 'utf8');
  assert.doesNotMatch(source, /\/image|\/history|\/register|re-register|AttendanceSelfieCamera|getCurrentLocation|Attendance\/check/i);
  assert.match(source, /granular backend permission enforcement is incomplete/);
});

test('Face Identity and Audit Logs use server paging and reject stale list and detail responses', () => {
  const face = fs.readFileSync(adminFile('AdminFaceIdentityScreen.jsx'), 'utf8');
  const audit = fs.readFileSync(adminFile('AdminAuditLogsScreen.jsx'), 'utf8');
  for (const source of [face, audit]) {
    assert.match(source, /requestRef\.current !== requestId/);
    assert.match(source, /detailRef\.current !== requestId/);
    assert.match(source, /identity/);
    assert.match(source, /pageSize|PageSize/);
    assert.match(source, /controllerRef\.current\?\.abort/);
  }
});

test('audit safe-field whitelist redacts nested secrets, tokens, face data, and JWT values', () => {
  const model = loadModule(adminFile('adminPhase5Model.js'));
  const redacted = model.redactAuditValue(JSON.stringify({ password: 'secret', nested: { accessToken: 'abc', safe: 'visible', faceImage: 'bytes' }, value: 'eyJabc.def.ghi' }));
  assert.equal(redacted.includes('secret'), false);
  assert.equal(redacted.includes('abc'), false);
  assert.equal(redacted.includes('bytes'), false);
  assert.equal(redacted.includes('visible'), true);
  assert.equal(redacted.includes('eyJabc.def.ghi'), false);
  assert.equal(model.redactAuditText('password=hunter2 token: abc eyJone.two.three').includes('hunter2'), false);
  const normalized = model.normalizeAuditPage({ data: { data: { items: [{ Id: 1, Action: 'Update', Module: 'Employee', OldValues: '{"bankAccount":"1"}' }], Page: 1, TotalPages: 1, TotalCount: 1 } } });
  assert.equal(normalized.valid, true);
  assert.equal(normalized.items[0].oldValues.includes('[REDACTED]'), true);
  assert.equal('raw' in normalized.items[0], false);
});

test('all implemented Phase 5 routes are guarded before screen mount with exact permissions', () => {
  const source = fs.readFileSync(adminFile('AdminNavigator.jsx'), 'utf8');
  for (const [screen, permission] of [['AdminPayrollScreen', 'PAYROLL'], ['AdminFaceIdentityScreen', 'FACE_IDENTITY'], ['AdminAuditLogsScreen', 'AUDIT_LOGS']]) assert.match(source, new RegExp(`guardedScreen\\(${screen}, ADMIN_PHASE5_MODULES\\.${permission}\\)`));
});

test('dashboard exposes only verified Phase 5 launchers and keeps blocked modules non-interactive', () => {
  const source = fs.readFileSync(adminFile('AdminDashboardScreen.jsx'), 'utf8');
  assert.match(source, /Payroll: ROUTES\.ADMIN_PAYROLL/);
  assert.match(source, /'Face Identity': ROUTES\.ADMIN_FACE_IDENTITY/);
  assert.match(source, /'Audit Logs': ROUTES\.ADMIN_AUDIT_LOGS/);
  assert.doesNotMatch(source, /Reports: ROUTES\.ADMIN_REPORTS/);
  assert.doesNotMatch(source, /'Offer Letters': ROUTES\.ADMIN_LETTERS/);
});

test('Phase 5 screens clear sensitive state on Admin identity changes', () => {
  for (const name of ['AdminPayrollScreen.jsx', 'AdminFaceIdentityScreen.jsx', 'AdminAuditLogsScreen.jsx']) {
    const source = fs.readFileSync(adminFile(name), 'utf8');
    assert.match(source, /identity/);
    assert.match(source, /setState\(\{ items: \[\]/);
  }
});
