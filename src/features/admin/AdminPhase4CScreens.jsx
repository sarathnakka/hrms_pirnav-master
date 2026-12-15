import React from 'react';
import AdminCatalogScreen from './AdminCatalogScreen';
import { ADMIN_PHASE4_ENDPOINTS } from './adminPhase4Api';
import { ADMIN_PHASE4_MODULES } from './adminPhase4Model';

const configs = {
  tickets: { kind: 'tickets', moduleName: ADMIN_PHASE4_MODULES.TICKETS, title: 'All Tickets', subtitle: 'Admin ticket directory', listEndpoint: ADMIN_PHASE4_ENDPOINTS.tickets, detailEndpoint: ADMIN_PHASE4_ENDPOINTS.ticket, emptyIcon: 'ticket-outline' },
  onboarding: { kind: 'onboarding', moduleName: ADMIN_PHASE4_MODULES.ONBOARDING, title: 'Onboarding', subtitle: 'Organization candidates', listEndpoint: ADMIN_PHASE4_ENDPOINTS.onboarding, emptyIcon: 'person-add-outline' },
};
export const AdminTicketsScreen = (props) => <AdminCatalogScreen {...props} config={configs.tickets} />;
export const AdminOnboardingScreen = (props) => <AdminCatalogScreen {...props} config={configs.onboarding} />;
