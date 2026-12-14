function text(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function strictBoolean(value) {
  return value === true;
}

export function createDeniedAdminPermissionState() {
  return { modules: [], isLoading: false, error: '' };
}

export function normalizeAdminPermissionResponse(response) {
  const payload = response?.data ?? response;
  const modules = payload?.modules ?? payload?.Modules;

  if (!payload || !Array.isArray(modules)) {
    return { valid: false, adminId: '', adminEmail: '', modules: [] };
  }

  const normalizedModules = modules
    .map((module) => {
      const moduleName = text(module?.moduleName ?? module?.ModuleName);
      if (!moduleName) return null;

      return {
        moduleId: text(module?.moduleId ?? module?.ModuleId),
        moduleName,
        canAccess: strictBoolean(module?.canAccess ?? module?.CanAccess),
        canView: strictBoolean(module?.canView ?? module?.CanView),
        canAdd: strictBoolean(module?.canAdd ?? module?.CanAdd),
        canEdit: strictBoolean(module?.canEdit ?? module?.CanEdit),
        canDelete: strictBoolean(module?.canDelete ?? module?.CanDelete),
      };
    })
    .filter(Boolean);

  if (normalizedModules.length !== modules.length) {
    return { valid: false, adminId: '', adminEmail: '', modules: [] };
  }

  return {
    valid: true,
    adminId: text(payload?.adminId ?? payload?.AdminId),
    adminEmail: text(payload?.adminEmail ?? payload?.AdminEmail),
    modules: normalizedModules,
  };
}

export function getViewableAdminModules(modules) {
  if (!Array.isArray(modules)) return [];
  return modules.filter((module) => module?.canAccess === true && module?.canView === true);
}

export function findAdminModulePermission(modules, moduleName) {
  const expectedName = text(moduleName);
  if (!expectedName || !Array.isArray(modules)) return null;
  return modules.find((module) => module?.moduleName === expectedName) || null;
}

export function hasAdminModuleAction(modules, moduleName, action) {
  const permission = findAdminModulePermission(modules, moduleName);
  if (!permission || permission.canAccess !== true) return false;

  const actionKey = {
    view: 'canView',
    add: 'canAdd',
    edit: 'canEdit',
    delete: 'canDelete',
  }[String(action || '').trim().toLowerCase()];

  return Boolean(actionKey && permission[actionKey] === true);
}
