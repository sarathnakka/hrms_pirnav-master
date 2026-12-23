export const ADMIN_MODULE_GROUPS = Object.freeze([
  { key: 'people', label: 'People', icon: 'people-outline' },
  { key: 'time', label: 'Time & Attendance', icon: 'time-outline' },
  { key: 'leave', label: 'Leave & Approvals', icon: 'checkmark-done-outline' },
  { key: 'organization', label: 'Organization', icon: 'business-outline' },
  { key: 'work', label: 'Work Management', icon: 'briefcase-outline' },
  { key: 'payroll', label: 'Payroll & Documents', icon: 'document-text-outline' },
  { key: 'security', label: 'Security & Governance', icon: 'shield-checkmark-outline' },
  { key: 'other', label: 'Other access', icon: 'grid-outline' },
]);

const PRESENTATION = Object.freeze({
  Dashboard: { group: 'other', label: 'Dashboard', subtitle: 'Admin overview', icon: 'speedometer-outline' },
  Roles: { group: 'security', label: 'Roles', subtitle: 'Review organization roles', icon: 'shield-outline' },
  'Screen Permissions': { group: 'security', label: 'Screen permissions', subtitle: 'Manage role and employee access', icon: 'key-outline' },
  Employees: { group: 'people', label: 'Employees', subtitle: 'Browse the employee directory', icon: 'people-outline' },
  'Add Employee': { group: 'people', label: 'Add employee', subtitle: 'Employee onboarding', icon: 'person-add-outline' },
  'Company Details': { group: 'organization', label: 'Company details', subtitle: 'Organization profile', icon: 'business-outline' },
  'Job Openings': { group: 'people', label: 'Job openings', subtitle: 'Recruitment planning', icon: 'newspaper-outline' },
  Attendance: { group: 'time', label: 'Attendance', subtitle: 'Review daily attendance', icon: 'calendar-outline' },
  'User Attendance': { group: 'time', label: 'User attendance', subtitle: 'Employee attendance access', icon: 'time-outline' },
  'Leave Management': { group: 'leave', label: 'Leave & WFH', subtitle: 'Review employee requests', icon: 'calendar-number-outline' },
  'User Leave Management': { group: 'leave', label: 'User leave management', subtitle: 'Employee leave access', icon: 'calendar-clear-outline' },
  Notifications: { group: 'security', label: 'Admin notifications', subtitle: 'Review organization notifications', icon: 'notifications-outline' },
  'User Notifications': { group: 'security', label: 'User notifications', subtitle: 'Employee notification access', icon: 'notifications-circle-outline' },
  Departments: { group: 'organization', label: 'Departments', subtitle: 'Organization department directory', icon: 'business-outline', readOnly: true },
  Teams: { group: 'organization', label: 'Teams', subtitle: 'Team and reporting structure', icon: 'git-network-outline', readOnly: true },
  Holidays: { group: 'time', label: 'Holidays', subtitle: 'Organization holiday calendar', icon: 'calendar-outline', readOnly: true },
  Clients: { group: 'work', label: 'Clients', subtitle: 'Client directory', icon: 'people-circle-outline', readOnly: true },
  Projects: { group: 'work', label: 'Projects', subtitle: 'Project portfolio', icon: 'briefcase-outline', readOnly: true },
  Assets: { group: 'organization', label: 'Assets', subtitle: 'Assigned asset inventory', icon: 'laptop-outline', readOnly: true },
  'All Tickets': { group: 'work', label: 'All tickets', subtitle: 'Organization support tickets', icon: 'ticket-outline', readOnly: true },
  'My Tickets': { group: 'work', label: 'My tickets', subtitle: 'Employee ticket access', icon: 'ticket-outline' },
  'Task Management': { group: 'work', label: 'Task management', subtitle: 'Organization task workflow', icon: 'checkbox-outline' },
  'User Task Management': { group: 'work', label: 'User task management', subtitle: 'Employee task access', icon: 'checkmark-circle-outline' },
  'My Teams': { group: 'organization', label: 'My teams', subtitle: 'Employee team access', icon: 'people-circle-outline' },
  'My Resignation': { group: 'people', label: 'My resignation', subtitle: 'Employee resignation workflow', icon: 'exit-outline' },
  'Onboarding List': { group: 'people', label: 'Onboarding', subtitle: 'Candidate onboarding progress', icon: 'person-add-outline', readOnly: true },
  Payroll: { group: 'payroll', label: 'Payroll', subtitle: 'Secure payslip review', icon: 'wallet-outline', readOnly: true },
  'User Payslip': { group: 'payroll', label: 'User payslip', subtitle: 'Employee payslip access', icon: 'receipt-outline' },
  'Offer Letters': { group: 'payroll', label: 'Offer letters', subtitle: 'Document workflow', icon: 'document-outline' },
  Reports: { group: 'work', label: 'Reports', subtitle: 'Organization reporting', icon: 'bar-chart-outline' },
  'Face Identity': { group: 'security', label: 'Face identity', subtitle: 'Registration status overview', icon: 'scan-outline', readOnly: true },
  'Face Identity - View Registered Faces': { group: 'security', label: 'View registered faces', subtitle: 'Face Identity sub-permission', icon: 'eye-outline' },
  'Face Identity - Register Face': { group: 'security', label: 'Register face', subtitle: 'Face Identity sub-permission', icon: 'person-add-outline' },
  'Face Identity - Re-register Face': { group: 'security', label: 'Re-register face', subtitle: 'Face Identity sub-permission', icon: 'refresh-outline' },
  'Face Identity - View Verification History': { group: 'security', label: 'Verification history', subtitle: 'Face Identity sub-permission', icon: 'time-outline' },
  'Audit Logs': { group: 'security', label: 'Audit logs', subtitle: 'Redacted organization activity', icon: 'list-outline', readOnly: true },
});

function normalizeSearch(value) {
  return String(value || '').trim().toLowerCase();
}

export function getAdminModulePresentation(moduleName) {
  const canonicalName = String(moduleName || '').trim();
  const configured = PRESENTATION[canonicalName];
  if (!canonicalName || !configured) return null;
  return {
    canonicalName,
    group: configured.group,
    label: configured.label,
    subtitle: configured.subtitle,
    icon: configured.icon,
    readOnly: configured.readOnly === true,
  };
}

export function buildAuthorizedModuleSections(modules, query = '') {
  if (!Array.isArray(modules)) return [];
  const search = normalizeSearch(query);
  const buckets = new Map(ADMIN_MODULE_GROUPS.map((group) => [group.key, []]));
  const seen = new Set();

  modules.forEach((module) => {
    const presentation = getAdminModulePresentation(module?.moduleName);
    if (!presentation || seen.has(presentation.canonicalName)) return;
    seen.add(presentation.canonicalName);
    const searchable = `${presentation.label} ${presentation.subtitle} ${presentation.canonicalName}`.toLowerCase();
    if (search && !searchable.includes(search)) return;
    buckets.get(presentation.group)?.push({ ...module, ...presentation });
  });

  return ADMIN_MODULE_GROUPS.map((group) => ({
    ...group,
    data: buckets.get(group.key).sort((left, right) => left.label.localeCompare(right.label)),
  })).filter((group) => group.data.length > 0);
}
