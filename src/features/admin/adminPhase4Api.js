import { apiClient } from '../../services/apiClient';

export const ADMIN_PHASE4_ENDPOINTS = Object.freeze({
  departments: '/api/Departments',
  department: (id) => `/api/Departments/${encodeURIComponent(id)}`,
  teams: '/api/Team',
  team: (id) => `/api/Team/${encodeURIComponent(id)}`,
  holidays: '/api/Holidays',
  clients: '/api/Clients',
  client: (name) => `/api/Clients/by-name/${encodeURIComponent(name)}`,
  projects: '/api/Projects',
  project: (id) => `/api/Projects/${encodeURIComponent(id)}`,
  assets: '/api/Assets',
  asset: (id) => `/api/Assets/${encodeURIComponent(id)}`,
  tickets: '/api/Ticket/GetAll',
  ticket: (id) => `/api/Ticket/${encodeURIComponent(id)}`,
  onboarding: '/api/Onboarding/candidates',
});

export const getAdminPhase4List = (token, endpoint, options = {}) =>
  apiClient.get(endpoint, { ...options, token });

export const getAdminPhase4Details = (token, endpoint, options = {}) =>
  apiClient.get(endpoint, { ...options, token });
