import React from 'react';
import { createStackNavigator } from '@react-navigation/stack';

import { ROUTES } from '../../app/navigation/routeNames';
import { colors } from '../../theme';
import AdminDashboardScreen from './AdminDashboardScreen';
import {
  AdminEmployeePermissionsScreen,
  AdminRoleEmployeesScreen,
  AdminRolePermissionsScreen,
  AdminRolesScreen,
} from './AdminRoleScreens';

const Stack = createStackNavigator();

export default function AdminNavigator() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false, cardStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name={ROUTES.ADMIN_DASHBOARD} component={AdminDashboardScreen} />
      <Stack.Screen name={ROUTES.ADMIN_ROLES} component={AdminRolesScreen} />
      <Stack.Screen name={ROUTES.ADMIN_PERMISSION_ROLES} component={AdminRolesScreen} />
      <Stack.Screen name={ROUTES.ADMIN_ROLE_PERMISSIONS} component={AdminRolePermissionsScreen} />
      <Stack.Screen name={ROUTES.ADMIN_ROLE_EMPLOYEES} component={AdminRoleEmployeesScreen} />
      <Stack.Screen name={ROUTES.ADMIN_EMPLOYEE_PERMISSIONS} component={AdminEmployeePermissionsScreen} />
    </Stack.Navigator>
  );
}
