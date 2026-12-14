export const ADMIN_PHASE5_MODULES = Object.freeze({
  PAYROLL: 'Payroll',
  REPORTS: 'Reports',
  LETTERS: 'Offer Letters',
  FACE_IDENTITY: 'Face Identity',
  FACE_VIEW_FACES: 'Face Identity - View Registered Faces',
  FACE_REGISTER: 'Face Identity - Register Face',
  FACE_RE_REGISTER: 'Face Identity - Re-register Face',
  FACE_HISTORY: 'Face Identity - View Verification History',
  AUDIT_LOGS: 'Audit Logs',
});

export const PHASE5_PAGE_SIZE = 10;
const text = (value) => value === null || value === undefined ? '' : String(value).trim();
const valueFor = (record, keys) => {
  for (const key of keys) if (record?.[key] !== null && record?.[key] !== undefined) return record[key];
  return null;
};
const stringFor = (record, keys) => text(valueFor(record, keys));
const decimalFor = (record, keys) => {
  const raw = valueFor(record, keys);
  if (raw === null || raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
};

export function normalizePayroll(response) {
  const source = Array.isArray(response) ? response : Array.isArray(response?.data) ? response.data : null;
  if (!source) return { valid: false, items: [] };
  const items = source.map((record) => ({
    id: decimalFor(record, ['id', 'Id']),
    employeeId: stringFor(record, ['employeeId', 'EmployeeId']),
    employeeName: stringFor(record, ['employeeName', 'EmployeeName']),
    month: stringFor(record, ['month', 'Month']),
    year: decimalFor(record, ['year', 'Year']),
    ctc: decimalFor(record, ['ctc', 'CTC']),
    gross: decimalFor(record, ['grossSalary', 'GrossSalary']),
    deductions: decimalFor(record, ['totalDeductions', 'TotalDeductions']),
    net: decimalFor(record, ['netSalary', 'NetSalary']),
    generatedAt: stringFor(record, ['generated_On', 'Generated_On', 'generatedOn', 'GeneratedOn']),
  })).filter((item) => Number.isInteger(item.id) && item.id > 0 && item.employeeId);
  return { valid: items.length === source.length, items };
}

export function normalizeFaceSummary(response) {
  const source = response?.data ?? response;
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  return {
    total: decimalFor(source, ['totalEmployees', 'TotalEmployees']),
    registered: decimalFor(source, ['registeredFaces', 'RegisteredFaces']),
    unregistered: decimalFor(source, ['notRegisteredFaces', 'NotRegisteredFaces']),
    reRegistration: decimalFor(source, ['needsReRegistration', 'NeedsReRegistration']),
  };
}

export function normalizeFacePage(response) {
  const root = response?.data ?? response;
  const source = Array.isArray(root) ? root : root?.items ?? root?.Items;
  if (!Array.isArray(source)) return { valid: false, items: [], page: 1, totalPages: 1, total: 0 };
  const items = source.map((record) => ({
    employeeId: stringFor(record, ['employeeId', 'EmployeeId']),
    employeeName: stringFor(record, ['employeeName', 'EmployeeName']),
    department: stringFor(record, ['department', 'Department']),
    role: stringFor(record, ['roleName', 'RoleName']),
    status: stringFor(record, ['status', 'Status', 'registrationStatus', 'RegistrationStatus']),
    registeredAt: stringFor(record, ['registeredAt', 'RegisteredAt']),
    lastVerifiedAt: stringFor(record, ['lastVerifiedAt', 'LastVerifiedAt']),
  })).filter((item) => item.employeeId);
  const page = decimalFor(root, ['pageNumber', 'PageNumber', 'page', 'Page']) || 1;
  const total = decimalFor(root, ['totalCount', 'TotalCount']) ?? items.length;
  const totalPages = decimalFor(root, ['totalPages', 'TotalPages']) || Math.max(1, Math.ceil(total / PHASE5_PAGE_SIZE));
  return { valid: items.length === source.length, items, page, totalPages, total };
}

export function normalizeFaceDetails(response) {
  const page = normalizeFacePage([response?.data ?? response]);
  return page.valid ? page.items[0] : null;
}

const SENSITIVE_KEY = /(password|passcode|token|secret|authorization|cookie|face|image|biometric|embedding|similarity|bank|accountnumber|taxid|government|aadhaar|pan)/i;
const JWT_VALUE = /eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/g;

export function redactAuditText(value) {
  return text(value)
    .replace(JWT_VALUE, '[REDACTED]')
    .replace(/(password|passcode|token|secret|authorization|cookie|face(?:image)?|biometric|embedding|bank(?:account)?|taxid|governmentid|aadhaar|pan)\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^,;\s}\]]+)/gi, '$1=[REDACTED]');
}

export function redactAuditValue(value) {
  if (value === null || value === undefined || value === '') return '';
  let parsed = value;
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value); } catch { return redactAuditText(value); }
  }
  const walk = (current) => {
    if (Array.isArray(current)) return current.map(walk);
    if (!current || typeof current !== 'object') return typeof current === 'string' ? redactAuditText(current) : current;
    return Object.fromEntries(Object.entries(current).map(([key, nested]) => [key, SENSITIVE_KEY.test(key) ? '[REDACTED]' : walk(nested)]));
  };
  return JSON.stringify(walk(parsed), null, 2);
}

export function normalizeAuditPage(response) {
  const root = response?.data?.data ?? response?.data ?? response;
  const source = root?.items ?? root?.Items;
  if (!Array.isArray(source)) return { valid: false, items: [], page: 1, totalPages: 1, total: 0 };
  const items = source.map((record) => ({
    id: decimalFor(record, ['id', 'Id']),
    actor: stringFor(record, ['userName', 'UserName']),
    actorId: stringFor(record, ['userId', 'UserId']),
    role: stringFor(record, ['userRole', 'UserRole']),
    action: stringFor(record, ['action', 'Action']),
    module: stringFor(record, ['module', 'Module']),
    entity: stringFor(record, ['entityName', 'EntityName']),
    entityId: stringFor(record, ['entityId', 'EntityId']),
    description: redactAuditText(valueFor(record, ['description', 'Description'])),
    method: stringFor(record, ['requestMethod', 'RequestMethod']),
    statusCode: decimalFor(record, ['statusCode', 'StatusCode']),
    createdAt: stringFor(record, ['createdAt', 'CreatedAt']),
    oldValues: redactAuditValue(valueFor(record, ['oldValues', 'OldValues'])),
    newValues: redactAuditValue(valueFor(record, ['newValues', 'NewValues'])),
  })).filter((item) => Number.isInteger(item.id) && item.id > 0);
  return {
    valid: items.length === source.length,
    items,
    page: decimalFor(root, ['page', 'Page']) || 1,
    totalPages: decimalFor(root, ['totalPages', 'TotalPages']) || 1,
    total: decimalFor(root, ['totalCount', 'TotalCount']) ?? items.length,
  };
}

export function normalizeAuditDetails(response) {
  const record = response?.data?.data ?? response?.data ?? response;
  if (!record || typeof record !== 'object' || Array.isArray(record)) return null;
  const page = normalizeAuditPage({ items: [record], page: 1, totalPages: 1, totalCount: 1 });
  return page.valid ? page.items[0] : null;
}

export function normalizeAuditSummary(response) {
  const source = response?.data?.data ?? response?.data ?? response;
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  return {
    total: decimalFor(source, ['totalActivities', 'TotalActivities']),
    users: decimalFor(source, ['uniqueUsers', 'UniqueUsers']),
    recent: stringFor(source, ['recentActivityTimestamp', 'RecentActivityTimestamp']),
  };
}

export function formatMoney(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'Unavailable';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(value));
}
