import React from 'react';
import { createStackNavigator } from '@react-navigation/stack';

import { ROUTES } from '../../app/navigation/routeNames';
import { colors } from '../../theme';
import AdminDashboardScreen from './AdminDashboardScreen';
import AdminAttendanceScreen from './AdminAttendanceScreen';
import { ADMIN_ATTENDANCE_MODULE } from './adminAttendanceModel';
import { AdminEmployeeDetailsScreen, AdminEmployeesScreen } from './AdminEmployeesScreens';
import { ADMIN_EMPLOYEES_MODULE } from './adminEmployeesModel';
import AdminLeaveScreen from './AdminLeaveScreen';
import { ADMIN_LEAVE_MODULE } from './adminLeaveModel';
import AdminNotificationsScreen from './AdminNotificationsScreen';
import { ADMIN_NOTIFICATIONS_MODULE } from './adminNotificationsModel';
import { AdminModuleGuard } from './AdminPhase3Components';
import { AdminDepartmentsScreen, AdminHolidaysScreen, AdminTeamsScreen } from './AdminPhase4AScreens';
import { AdminAssetsScreen, AdminClientsScreen, AdminProjectsScreen } from './AdminPhase4BScreens';
import { AdminOnboardingScreen, AdminTicketsScreen } from './AdminPhase4CScreens';
import { ADMIN_PHASE4_MODULES } from './adminPhase4Model';
import AdminAuditLogsScreen from './AdminAuditLogsScreen';
import AdminFaceIdentityScreen from './AdminFaceIdentityScreen';
import AdminPayrollScreen from './AdminPayrollScreen';
import { ADMIN_PHASE5_MODULES } from './adminPhase5Model';
import {
  AdminEmployeePermissionsScreen,
  AdminRoleEmployeesScreen,
  AdminRolePermissionsScreen,
  AdminRolesScreen,
} from './AdminRoleScreens';

const Stack = createStackNavigator();

function guardedScreen(Screen, moduleName) {
  return function GuardedAdminScreen(props) {
    return (
      <AdminModuleGuard moduleName={moduleName}>
        <Screen {...props} />
      </AdminModuleGuard>
    );
  };
}

const GuardedAdminEmployees = guardedScreen(AdminEmployeesScreen, ADMIN_EMPLOYEES_MODULE);
const GuardedAdminEmployeeDetails = guardedScreen(AdminEmployeeDetailsScreen, ADMIN_EMPLOYEES_MODULE);
const GuardedAdminAttendance = guardedScreen(AdminAttendanceScreen, ADMIN_ATTENDANCE_MODULE);
const GuardedAdminLeave = guardedScreen(AdminLeaveScreen, ADMIN_LEAVE_MODULE);
const GuardedAdminNotifications = guardedScreen(AdminNotificationsScreen, ADMIN_NOTIFICATIONS_MODULE);
const GuardedAdminDepartments = guardedScreen(AdminDepartmentsScreen, ADMIN_PHASE4_MODULES.DEPARTMENTS);
const GuardedAdminTeams = guardedScreen(AdminTeamsScreen, ADMIN_PHASE4_MODULES.TEAMS);
const GuardedAdminHolidays = guardedScreen(AdminHolidaysScreen, ADMIN_PHASE4_MODULES.HOLIDAYS);
const GuardedAdminClients = guardedScreen(AdminClientsScreen, ADMIN_PHASE4_MODULES.CLIENTS);
const GuardedAdminProjects = guardedScreen(AdminProjectsScreen, ADMIN_PHASE4_MODULES.PROJECTS);
const GuardedAdminAssets = guardedScreen(AdminAssetsScreen, ADMIN_PHASE4_MODULES.ASSETS);
const GuardedAdminTickets = guardedScreen(AdminTicketsScreen, ADMIN_PHASE4_MODULES.TICKETS);
const GuardedAdminOnboarding = guardedScreen(AdminOnboardingScreen, ADMIN_PHASE4_MODULES.ONBOARDING);
const GuardedAdminPayroll = guardedScreen(AdminPayrollScreen, ADMIN_PHASE5_MODULES.PAYROLL);
const GuardedAdminFaceIdentity = guardedScreen(AdminFaceIdentityScreen, ADMIN_PHASE5_MODULES.FACE_IDENTITY);
const GuardedAdminAuditLogs = guardedScreen(AdminAuditLogsScreen, ADMIN_PHASE5_MODULES.AUDIT_LOGS);

export default function AdminNavigator() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false, cardStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name={ROUTES.ADMIN_DASHBOARD} component={AdminDashboardScreen} />
      <Stack.Screen name={ROUTES.ADMIN_ROLES} component={AdminRolesScreen} />
      <Stack.Screen name={ROUTES.ADMIN_PERMISSION_ROLES} component={AdminRolesScreen} />
      <Stack.Screen name={ROUTES.ADMIN_ROLE_PERMISSIONS} component={AdminRolePermissionsScreen} />
      <Stack.Screen name={ROUTES.ADMIN_ROLE_EMPLOYEES} component={AdminRoleEmployeesScreen} />
      <Stack.Screen name={ROUTES.ADMIN_EMPLOYEE_PERMISSIONS} component={AdminEmployeePermissionsScreen} />
      <Stack.Screen name={ROUTES.ADMIN_EMPLOYEES} component={GuardedAdminEmployees} />
      <Stack.Screen name={ROUTES.ADMIN_EMPLOYEE_DETAILS} component={GuardedAdminEmployeeDetails} />
      <Stack.Screen name={ROUTES.ADMIN_ATTENDANCE} component={GuardedAdminAttendance} />
      <Stack.Screen name={ROUTES.ADMIN_LEAVE} component={GuardedAdminLeave} />
      <Stack.Screen name={ROUTES.ADMIN_NOTIFICATIONS} component={GuardedAdminNotifications} />
      <Stack.Screen name={ROUTES.ADMIN_DEPARTMENTS} component={GuardedAdminDepartments} />
      <Stack.Screen name={ROUTES.ADMIN_TEAMS} component={GuardedAdminTeams} />
      <Stack.Screen name={ROUTES.ADMIN_HOLIDAYS} component={GuardedAdminHolidays} />
      <Stack.Screen name={ROUTES.ADMIN_CLIENTS} component={GuardedAdminClients} />
      <Stack.Screen name={ROUTES.ADMIN_PROJECTS} component={GuardedAdminProjects} />
      <Stack.Screen name={ROUTES.ADMIN_ASSETS} component={GuardedAdminAssets} />
      <Stack.Screen name={ROUTES.ADMIN_TICKETS} component={GuardedAdminTickets} />
      <Stack.Screen name={ROUTES.ADMIN_ONBOARDING} component={GuardedAdminOnboarding} />
      <Stack.Screen name={ROUTES.ADMIN_PAYROLL} component={GuardedAdminPayroll} />
      <Stack.Screen name={ROUTES.ADMIN_FACE_IDENTITY} component={GuardedAdminFaceIdentity} />
      <Stack.Screen name={ROUTES.ADMIN_AUDIT_LOGS} component={GuardedAdminAuditLogs} />
    </Stack.Navigator>
  );
}
