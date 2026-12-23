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
  const factory = vm.runInNewContext(`(function(require, module, exports) { ${code}\n})`, { Array, Boolean, Date, Error, JSON, Map, Math, Number, Object, Promise, RegExp, Set, String });
  factory((request) => dependencies[request] || require(request), module, module.exports);
  return module.exports;
}

const adminFile = (name) => path.resolve(__dirname, '..', name);
const plain = (value) => JSON.parse(JSON.stringify(value));

test('Phase 4 API uses exact Admin list/detail endpoints with centralized authenticated client', async () => {
  const calls = [];
  const api = loadModule(adminFile('adminPhase4Api.js'), { '../../services/apiClient': { apiClient: { get: async (...args) => calls.push(args) } } });
  for (const endpoint of Object.values(api.ADMIN_PHASE4_ENDPOINTS).filter((value) => typeof value === 'string')) await api.getAdminPhase4List('token', endpoint);
  await api.getAdminPhase4Details('token', api.ADMIN_PHASE4_ENDPOINTS.team(12));
  assert.deepEqual(calls.map(([endpoint]) => endpoint), ['/api/Departments', '/api/Team', '/api/Holidays', '/api/Clients', '/api/Projects', '/api/Assets', '/api/Ticket/GetAll', '/api/Onboarding/candidates', '/api/Team/12']);
  assert.equal(calls.every(([, options]) => options.token === 'token'), true);
});

test('Phase 4A normalizes Departments, Teams and date-only Holidays without shifting', () => {
  const model = loadModule(adminFile('adminPhase4Model.js'));
  const department = model.normalizePhase4Response([{ Id: 1, DepartmentName: 'IT', MembersCount: 0 }], 'departments');
  const team = model.normalizePhase4Response([{ Id: 2, TeamName: 'Platform', TeamNumber: 'TM-02' }], 'teams');
  const holiday = model.normalizePhase4Response([{ Id: 3, Holiday_Name: 'New Year', Holiday_Date: '2027-01-01T00:00:00', Type: 'Public' }], 'holidays');
  assert.equal(department.items[0].title, 'IT');
  assert.equal(department.items[0].fields.find(([label]) => label === 'Members')[1], '0');
  assert.equal(team.items[0].subtitle, 'TM-02');
  assert.equal(holiday.items[0].subtitle, '2027-01-01');
  assert.equal(model.ADMIN_PHASE4_MODULES.HOLIDAYS, 'Holidays');
  assert.notEqual(model.ADMIN_PHASE4_MODULES.HOLIDAYS, 'User Holidays');
});

test('Admin Teams remains separate from Employee My Teams', () => {
  const apiSource = fs.readFileSync(adminFile('adminPhase4Api.js'), 'utf8');
  const screenSource = fs.readFileSync(adminFile('AdminPhase4AScreens.jsx'), 'utf8');
  assert.match(apiSource, /teams: '\/api\/Team'/);
  assert.doesNotMatch(apiSource, /my-team/);
  assert.match(screenSource, /ADMIN_PHASE4_MODULES\.TEAMS/);
});

test('Phase 4B normalizes business fields and preserves authoritative project client IDs', () => {
  const model = loadModule(adminFile('adminPhase4Model.js'));
  const client = model.normalizePhase4Response([{ Id: 1, Client_Name: 'Acme', Email: 'ops@acme.test' }], 'clients').items[0];
  const project = model.normalizePhase4Response([{ Id: 2, Project_Id: 'PRJ-2', Project_Name: 'Portal', ClientId: 1, Client: 'Acme', Start_Date: '2026-12-14' }], 'projects').items[0];
  const asset = model.normalizePhase4Response([{ Id: 3, AssetName: 'Laptop', SerialNo: 'S-1', AssignedTo: 'P310' }], 'assets').items[0];
  assert.equal(client.title, 'Acme');
  assert.equal(project.detailId, 'PRJ-2');
  assert.equal(project.fields.find(([label]) => label === 'Client')[1], 'Acme');
  assert.equal(asset.subtitle, 'S-1');
});

test('Phase 4C uses All Tickets endpoint only and never Employee My Tickets', () => {
  const source = fs.readFileSync(adminFile('adminPhase4Api.js'), 'utf8');
  assert.match(source, /tickets: '\/api\/Ticket\/GetAll'/);
  assert.doesNotMatch(source, /MyTickets/);
  assert.match(fs.readFileSync(adminFile('AdminPhase4CScreens.jsx'), 'utf8'), /ADMIN_PHASE4_MODULES\.TICKETS/);
});

test('Onboarding list excludes sensitive fields and has no activation mutation', () => {
  const model = loadModule(adminFile('adminPhase4Model.js'));
  const response = model.normalizePhase4Response([{ OnboardingId: 'ON-1', FullName: 'Candidate', Email: 'c@test', Status: 'Pending', TemporaryPassword: 'secret', GovernmentId: 'secret', BankAccount: 'secret' }], 'onboarding');
  const serialized = JSON.stringify(response.items[0]);
  assert.equal(response.valid, true);
  assert.equal(serialized.includes('secret'), false);
  const apiSource = fs.readFileSync(adminFile('adminPhase4Api.js'), 'utf8');
  assert.doesNotMatch(apiSource, /approve|complete|create-candidate/i);
});

test('all Phase 4 routes are guarded before screen mount with exact permissions', () => {
  const source = fs.readFileSync(adminFile('AdminNavigator.jsx'), 'utf8');
  for (const pair of [['AdminDepartmentsScreen', 'DEPARTMENTS'], ['AdminTeamsScreen', 'TEAMS'], ['AdminHolidaysScreen', 'HOLIDAYS'], ['AdminClientsScreen', 'CLIENTS'], ['AdminProjectsScreen', 'PROJECTS'], ['AdminAssetsScreen', 'ASSETS'], ['AdminTicketsScreen', 'TICKETS'], ['AdminOnboardingScreen', 'ONBOARDING']]) {
    assert.match(source, new RegExp(`guardedScreen\\(${pair[0]}, ADMIN_PHASE4_MODULES\\.${pair[1]}\\)`));
  }
});

test('Phase 4 catalog clears on account switch and rejects stale list/detail responses', () => {
  const source = fs.readFileSync(adminFile('AdminCatalogScreen.jsx'), 'utf8');
  assert.match(source, /identity/);
  assert.match(source, /requestRef\.current !== requestId/);
  assert.match(source, /detailRef\.current !== requestId/);
  assert.match(source, /setState\(\{ items: \[\], loading: true/);
  assert.match(source, /controllerRef\.current\?\.abort/);
});

test('Phase 4 is read-only because unsafe mutations are omitted', () => {
  const apiSource = fs.readFileSync(adminFile('adminPhase4Api.js'), 'utf8');
  const screenSource = fs.readFileSync(adminFile('AdminCatalogScreen.jsx'), 'utf8');
  assert.doesNotMatch(apiSource, /apiClient\.(post|put|delete)/);
  assert.match(screenSource, /AdminReadOnlyBadge/);
  assert.doesNotMatch(screenSource, /on(Create|Edit|Delete|Save)|createItem|editItem|deleteItem|saveItem/);
});

test('dashboard exposes only exact implemented Phase 4 canonical launchers', () => {
  const source = fs.readFileSync(adminFile('AdminDashboardScreen.jsx'), 'utf8');
  for (const entry of ['Departments: ROUTES.ADMIN_DEPARTMENTS', 'Teams: ROUTES.ADMIN_TEAMS', 'Holidays: ROUTES.ADMIN_HOLIDAYS', 'Clients: ROUTES.ADMIN_CLIENTS', 'Projects: ROUTES.ADMIN_PROJECTS', 'Assets: ROUTES.ADMIN_ASSETS', "'All Tickets': ROUTES.ADMIN_TICKETS", "'Onboarding List': ROUTES.ADMIN_ONBOARDING"]) assert.equal(source.includes(entry), true);
  assert.equal(source.includes("'User Holidays': ROUTES.ADMIN_HOLIDAYS"), false);
  assert.equal(source.includes("'My Tickets': ROUTES.ADMIN_TICKETS"), false);
});
