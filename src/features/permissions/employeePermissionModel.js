function text(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function strictBoolean(value) {
  return value === true;
}

export function createDeniedEmployeePermissionState() {
  return {
    modules: [],
    isLoading: false,
    error: '',
    sessionKey: '',
    loadedAt: 0,
  };
}

export function normalizeEmployeePermissionResponse(response) {
  if (!Array.isArray(response)) {
    return { valid: false, modules: [] };
  }

  const seenIds = new Set();
  const seenNames = new Set();
  const modules = [];

  for (const record of response) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      return { valid: false, modules: [] };
    }

    const moduleId = text(record.moduleId ?? record.ModuleId);
    const moduleName = text(record.moduleName ?? record.ModuleName);
    const type = text(record.type ?? record.Type);
    const requiredValues = [
      record.canAccess ?? record.CanAccess,
      record.canView ?? record.CanView,
      record.canAdd ?? record.CanAdd,
      record.canEdit ?? record.CanEdit,
      record.canDelete ?? record.CanDelete,
    ];

    if (
      !moduleId ||
      !moduleName ||
      requiredValues.some((value) => typeof value !== 'boolean') ||
      seenIds.has(moduleId) ||
      seenNames.has(moduleName)
    ) {
      return { valid: false, modules: [] };
    }

    seenIds.add(moduleId);
    seenNames.add(moduleName);
    modules.push({
      moduleId,
      moduleName,
      type,
      canAccess: strictBoolean(requiredValues[0]),
      canView: strictBoolean(requiredValues[1]),
      canAdd: strictBoolean(requiredValues[2]),
      canEdit: strictBoolean(requiredValues[3]),
      canDelete: strictBoolean(requiredValues[4]),
    });
  }

  return { valid: true, modules };
}

export function findEmployeeModule(modules, moduleName) {
  const expectedName = text(moduleName);
  if (!expectedName || !Array.isArray(modules)) return null;
  return modules.find((module) => module?.moduleName === expectedName) || null;
}

export function hasEmployeeModuleAction(modules, moduleName, action) {
  const permission = findEmployeeModule(modules, moduleName);
  if (!permission || permission.canAccess !== true) return false;

  const actionKey = {
    view: 'canView',
    add: 'canAdd',
    edit: 'canEdit',
    delete: 'canDelete',
  }[text(action).toLowerCase()];

  return Boolean(actionKey && permission[actionKey] === true);
}
