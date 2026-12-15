export const ADMIN_PHASE6_MODULES = Object.freeze({
  PERFORMANCE: 'Performance',
  RESIGNATIONS: 'EmployeeExit',
  CLEARANCE: 'Employee Clearance',
  EXIT_INTERVIEWS: 'Exit Interview',
  SETTLEMENT: 'Full & Final Settlement',
  SETTINGS: 'Settings',
});

const BLOCKED_PHASE6_MODULES = new Set(Object.values(ADMIN_PHASE6_MODULES));

export function filterSafeAdminModules(modules) {
  if (!Array.isArray(modules)) return [];
  return modules.filter((module) => !BLOCKED_PHASE6_MODULES.has(module?.moduleName));
}
