import React from 'react';
import AdminCatalogScreen from './AdminCatalogScreen';
import { ADMIN_PHASE4_ENDPOINTS } from './adminPhase4Api';
import { ADMIN_PHASE4_MODULES } from './adminPhase4Model';

const configs = {
  departments: { kind: 'departments', moduleName: ADMIN_PHASE4_MODULES.DEPARTMENTS, title: 'Departments', subtitle: 'Organization departments', listEndpoint: ADMIN_PHASE4_ENDPOINTS.departments, detailEndpoint: ADMIN_PHASE4_ENDPOINTS.department, emptyIcon: 'business-outline' },
  teams: { kind: 'teams', moduleName: ADMIN_PHASE4_MODULES.TEAMS, title: 'Teams', subtitle: 'Admin team directory', listEndpoint: ADMIN_PHASE4_ENDPOINTS.teams, detailEndpoint: ADMIN_PHASE4_ENDPOINTS.team, emptyIcon: 'people-outline' },
  holidays: { kind: 'holidays', moduleName: ADMIN_PHASE4_MODULES.HOLIDAYS, title: 'Holidays', subtitle: 'Company holiday calendar', listEndpoint: ADMIN_PHASE4_ENDPOINTS.holidays, emptyIcon: 'calendar-outline' },
};
export const AdminDepartmentsScreen = (props) => <AdminCatalogScreen {...props} config={configs.departments} />;
export const AdminTeamsScreen = (props) => <AdminCatalogScreen {...props} config={configs.teams} />;
export const AdminHolidaysScreen = (props) => <AdminCatalogScreen {...props} config={configs.holidays} />;
