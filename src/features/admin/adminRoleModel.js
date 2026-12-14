export const ADMIN_MODULE_NAMES = Object.freeze({
  ROLES: 'Roles',
  SCREEN_PERMISSIONS: 'Screen Permissions',
});

export const PERMISSION_ACTIONS = Object.freeze([
  { key: 'canView', label: 'View' },
  { key: 'canAdd', label: 'Add' },
  { key: 'canEdit', label: 'Edit' },
  { key: 'canDelete', label: 'Delete' },
]);

const FACE_IDENTITY_IDS = new Set(['81', '82', '83', '84', '85']);

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function text(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function strictBoolean(value) {
  return value === true;
}

function moduleKey(value) {
  return text(value?.moduleId ?? value?.ModuleId);
}

function normalizeActionRecord(record = {}) {
  const canView = strictBoolean(record?.canView ?? record?.CanView);
  const canAdd = strictBoolean(record?.canAdd ?? record?.CanAdd);
  const canEdit = strictBoolean(record?.canEdit ?? record?.CanEdit);
  const canDelete = strictBoolean(record?.canDelete ?? record?.CanDelete);
  return {
    canAccess: strictBoolean(record?.canAccess ?? record?.CanAccess),
    canView,
    canAdd,
    canEdit,
    canDelete,
  };
}

export function normalizeRolesResponse(response) {
  if (!Array.isArray(response)) return { valid: false, roles: [] };

  const roles = response.map((record) => {
    if (!isRecord(record)) return null;
    const roleId = Number(record.id);
    const roleName = text(record.name);
    const usersCount = Number(record.usersCount);
    if (
      !Number.isInteger(roleId) ||
      roleId <= 0 ||
      !roleName ||
      typeof record.isActive !== 'boolean' ||
      !Number.isInteger(usersCount) ||
      usersCount < 0
    ) {
      return null;
    }
    return {
      roleId,
      roleName,
      isActive: record.isActive,
      usersCount,
      systemScope: 'unknown',
      readOnly: true,
    };
  });

  if (roles.some((role) => !role)) return { valid: false, roles: [] };
  return { valid: true, roles: roles.sort((left, right) => right.roleId - left.roleId) };
}

export function normalizePermissionResponse(response) {
  if (!Array.isArray(response)) return { valid: false, permissions: [] };
  const seen = new Set();
  const permissions = [];

  for (const record of response) {
    if (!isRecord(record)) return { valid: false, permissions: [] };
    const moduleId = moduleKey(record);
    const moduleName = text(record.moduleName);
    if (!moduleId || !moduleName || seen.has(moduleId)) {
      return { valid: false, permissions: [] };
    }
    seen.add(moduleId);
    permissions.push({
      moduleId,
      moduleName,
      type: text(record.type),
      ...normalizeActionRecord(record),
    });
  }

  permissions.sort((left, right) => Number(left.moduleId) - Number(right.moduleId));
  return { valid: true, permissions };
}

export function normalizeRoleEmployeesResponse(response) {
  if (!Array.isArray(response)) return { valid: false, employees: [] };
  const employees = response.map((record) => {
    if (!isRecord(record)) return null;
    const employeeId = text(record.employee_Id);
    const employeeName = text(record.employeeName);
    const roleName = text(record.role);
    const status = text(record.status);
    if (!employeeId || !employeeName || !roleName) return null;
    return { employeeId, employeeName, roleName, status };
  });
  if (employees.some((employee) => !employee)) return { valid: false, employees: [] };
  return { valid: true, employees };
}

export function normalizeAdminCeiling(modules) {
  if (!Array.isArray(modules)) return [];
  const seen = new Set();
  return modules.reduce((result, module) => {
    const moduleId = moduleKey(module);
    if (!moduleId || seen.has(moduleId)) return result;
    seen.add(moduleId);
    result.push({
      moduleId,
      moduleName: text(module?.moduleName ?? module?.ModuleName),
      ...normalizeActionRecord(module),
    });
    return result;
  }, []);
}

function actionAllowed(record, action) {
  return Boolean(record?.canAccess === true && record?.[action] === true);
}

export function applyAdminCeiling(permissions, adminModules) {
  const ceilingById = new Map(
    normalizeAdminCeiling(adminModules).map((permission) => [permission.moduleId, permission])
  );
  return (Array.isArray(permissions) ? permissions : []).map((permission) => {
    const ceiling = ceilingById.get(moduleKey(permission));
    const next = {
      ...permission,
      canView: actionAllowed(ceiling, 'canView') && permission?.canView === true,
      canAdd: actionAllowed(ceiling, 'canAdd') && permission?.canAdd === true,
      canEdit: actionAllowed(ceiling, 'canEdit') && permission?.canEdit === true,
      canDelete: actionAllowed(ceiling, 'canDelete') && permission?.canDelete === true,
    };
    next.canAccess = next.canView || next.canAdd || next.canEdit || next.canDelete;
    return next;
  });
}

export function updatePermissionAction(permissions, adminModules, moduleId, action, enabled) {
  if (!PERMISSION_ACTIONS.some((item) => item.key === action)) return permissions;
  const ceiling = normalizeAdminCeiling(adminModules)
    .find((permission) => permission.moduleId === text(moduleId));
  if (enabled && !actionAllowed(ceiling, action)) return permissions;

  return (Array.isArray(permissions) ? permissions : []).map((permission) => {
    if (moduleKey(permission) !== text(moduleId)) return permission;
    const next = { ...permission, [action]: Boolean(enabled) };
    next.canAccess = PERMISSION_ACTIONS.some((item) => next[item.key] === true);
    return next;
  });
}

export function buildRolePermissionPayload(roleName, permissions, adminModules) {
  const normalizedName = text(roleName);
  if (!normalizedName) throw new Error('Role name is required.');
  const capped = applyAdminCeiling(permissions, adminModules);
  return {
    RoleName: normalizedName,
    Modules: capped.map((permission) => ({
      ModuleId: Number(permission.moduleId),
      CanView: permission.canView === true,
      CanAdd: permission.canAdd === true,
      CanEdit: permission.canEdit === true,
      CanDelete: permission.canDelete === true,
      CanAccess: permission.canAccess === true,
    })),
  };
}

export function calculateEffectivePermissions(adminModules, rolePermissions, individualPermissions) {
  const adminById = new Map(
    normalizeAdminCeiling(adminModules).map((permission) => [permission.moduleId, permission])
  );
  const individualById = new Map(
    (Array.isArray(individualPermissions) ? individualPermissions : [])
      .map((permission) => [moduleKey(permission), permission])
      .filter(([id]) => id)
  );

  return (Array.isArray(rolePermissions) ? rolePermissions : []).map((rolePermission) => {
    const id = moduleKey(rolePermission);
    const admin = adminById.get(id);
    const individual = individualById.get(id);
    const next = {
      ...rolePermission,
      moduleId: id,
      canView: actionAllowed(admin, 'canView') && rolePermission.canView === true &&
        individual?.canView === true,
      canAdd: actionAllowed(admin, 'canAdd') && rolePermission.canAdd === true &&
        individual?.canAdd === true,
      canEdit: actionAllowed(admin, 'canEdit') && rolePermission.canEdit === true &&
        individual?.canEdit === true,
      canDelete: actionAllowed(admin, 'canDelete') && rolePermission.canDelete === true &&
        individual?.canDelete === true,
    };
    next.canAccess = next.canView || next.canAdd || next.canEdit || next.canDelete;
    return next;
  });
}

export function buildUserPermissionPayload(employeeId, effectivePermissions, rolePermissions, adminModules) {
  const normalizedEmployeeId = text(employeeId);
  if (!normalizedEmployeeId) throw new Error('Employee ID is required.');
  const roleById = new Map(
    (Array.isArray(rolePermissions) ? rolePermissions : [])
      .map((permission) => [moduleKey(permission), permission])
      .filter(([id]) => id)
  );
  const constrained = applyAdminCeiling(effectivePermissions, adminModules).map((permission) => {
    const role = roleById.get(moduleKey(permission));
    const next = { ...permission };
    for (const { key } of PERMISSION_ACTIONS) {
      next[key] = role?.[key] === true && next[key] === true;
    }
    next.canAccess = PERMISSION_ACTIONS.some(({ key }) => next[key]);
    return next;
  });

  return {
    EmployeeId: normalizedEmployeeId,
    Modules: constrained.map((permission) => ({
      ModuleId: Number(permission.moduleId),
      CanView: permission.canView === true,
      CanAdd: permission.canAdd === true,
      CanEdit: permission.canEdit === true,
      CanDelete: permission.canDelete === true,
      CanAccess: permission.canAccess === true,
    })),
  };
}

export function groupPermissionRows(permissions) {
  const groups = new Map();
  for (const permission of Array.isArray(permissions) ? permissions : []) {
    const key = FACE_IDENTITY_IDS.has(moduleKey(permission))
      ? 'Face Identity'
      : text(permission.type) || 'Modules';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(permission);
  }
  return Array.from(groups, ([label, items]) => ({ label, items }));
}

export function arePermissionSetsEqual(left, right) {
  const serialize = (list) => JSON.stringify(
    (Array.isArray(list) ? list : []).map((permission) => ({
      moduleId: moduleKey(permission),
      ...Object.fromEntries(PERMISSION_ACTIONS.map(({ key }) => [key, permission?.[key] === true])),
    }))
  );
  return serialize(left) === serialize(right);
}

export function validateRoleName(value) {
  const normalized = text(value).replace(/\s+/g, ' ');
  if (!normalized) return { valid: false, value: '', error: 'Role name is required.' };
  if (normalized.length > 80) {
    return { valid: false, value: normalized, error: 'Role name must be 80 characters or fewer.' };
  }
  return { valid: true, value: normalized, error: '' };
}

export function claimMutation(lockRef) {
  if (lockRef.current) return false;
  lockRef.current = true;
  return true;
}

export function releaseMutation(lockRef) {
  lockRef.current = false;
}
