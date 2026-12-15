import React from 'react';
import AdminCatalogScreen from './AdminCatalogScreen';
import { ADMIN_PHASE4_ENDPOINTS } from './adminPhase4Api';
import { ADMIN_PHASE4_MODULES } from './adminPhase4Model';

const configs = {
  clients: { kind: 'clients', moduleName: ADMIN_PHASE4_MODULES.CLIENTS, title: 'Clients', subtitle: 'Business client directory', listEndpoint: ADMIN_PHASE4_ENDPOINTS.clients, detailEndpoint: ADMIN_PHASE4_ENDPOINTS.client, emptyIcon: 'people-circle-outline' },
  projects: { kind: 'projects', moduleName: ADMIN_PHASE4_MODULES.PROJECTS, title: 'Projects', subtitle: 'Organization projects', listEndpoint: ADMIN_PHASE4_ENDPOINTS.projects, detailEndpoint: ADMIN_PHASE4_ENDPOINTS.project, emptyIcon: 'briefcase-outline' },
  assets: { kind: 'assets', moduleName: ADMIN_PHASE4_MODULES.ASSETS, title: 'Assets', subtitle: 'Organization asset register', listEndpoint: ADMIN_PHASE4_ENDPOINTS.assets, detailEndpoint: ADMIN_PHASE4_ENDPOINTS.asset, emptyIcon: 'cube-outline' },
};
export const AdminClientsScreen = (props) => <AdminCatalogScreen {...props} config={configs.clients} />;
export const AdminProjectsScreen = (props) => <AdminCatalogScreen {...props} config={configs.projects} />;
export const AdminAssetsScreen = (props) => <AdminCatalogScreen {...props} config={configs.assets} />;
