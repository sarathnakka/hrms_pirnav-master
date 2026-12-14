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
    </Stack.Navigator>
  );
}
