import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createStackNavigator } from '@react-navigation/stack';

import DashboardScreen from '../../features/dashboard/DashboardScreen';
import MyAttendanceScreen from '../../features/attendance/MyAttendanceScreen';
import EmployeeLeavesScreen from '../../features/leave/EmployeeLeavesScreen';
import EditEmployeeScreen from '../../features/employees/EditEmployeeScreen';
import MyHolidaysScreen from '../../features/holidays/MyHolidaysScreen';
import NotificationsScreen from '../../features/notifications/NotificationsScreen';
import PayslipScreen from '../../features/payslip/PayslipScreen';
import ProfileScreen from '../../features/profile/ProfileScreen';
import MyTicketsScreen from '../../features/tickets/MyTicketsScreen';
import TeamDetailsScreen from '../../features/teams/TeamDetailsScreen';
import TeamsScreen from '../../features/teams/TeamsScreen';
import EmployeePermissionGate from '../../features/permissions/EmployeePermissionGate';
import { EMPLOYEE_MODULES } from '../../features/permissions/employeePermissionPolicy';
import AppHeader from '../../shared/components/AppHeader';
import FloatingTabBar from '../../shared/components/FloatingTabBar';
import { KeyboardTabBarProvider } from '../../shared/keyboard/KeyboardTabBarGuard';
import { colors } from '../../theme';
import { ROUTES } from './routeNames';

const Tab = createBottomTabNavigator();
const TeamsStack = createStackNavigator();

function withEmployeePermission(Component, moduleName) {
  return function ProtectedEmployeeScreen(props) {
    return (
      <EmployeePermissionGate moduleName={moduleName}>
        <Component {...props} />
      </EmployeePermissionGate>
    );
  };
}

function getTabTitle(routeName) {
  if (routeName === ROUTES.MY_ATTENDANCE) return 'My Attendance';
  if (routeName === ROUTES.EMPLOYEE_LEAVES) return 'Employee Leaves';
  if (routeName === ROUTES.EDIT_EMPLOYEE) return 'Edit Employee';
  if (routeName === ROUTES.MY_HOLIDAYS) return 'My Holidays';
  if (routeName === ROUTES.MY_TICKETS) return 'My Tickets';
  return routeName;
}

function TeamsFlowNavigator() {
  return (
    <TeamsStack.Navigator>
      <TeamsStack.Screen
        name={ROUTES.TEAMS}
        component={TeamsScreen}
        options={({ navigation }) => ({
          header: () => <AppHeader navigation={navigation} title="Teams" />,
        })}
      />
      <TeamsStack.Screen
        name={ROUTES.TEAM_DETAILS}
        component={TeamDetailsScreen}
        options={({ navigation }) => ({
          header: () => (
            <AppHeader
              navigation={navigation}
              title="Team Details"
              showBackButton
            />
          ),
        })}
      />
    </TeamsStack.Navigator>
  );
}

const ProtectedAttendanceScreen = withEmployeePermission(MyAttendanceScreen, EMPLOYEE_MODULES.ATTENDANCE);
const ProtectedLeavesScreen = withEmployeePermission(EmployeeLeavesScreen, EMPLOYEE_MODULES.LEAVES);
const ProtectedEditEmployeeScreen = withEmployeePermission(EditEmployeeScreen, EMPLOYEE_MODULES.ADD_EMPLOYEE);
const ProtectedHolidaysScreen = withEmployeePermission(MyHolidaysScreen, EMPLOYEE_MODULES.HOLIDAYS);
const ProtectedPayslipScreen = withEmployeePermission(PayslipScreen, EMPLOYEE_MODULES.PAYSLIP);
const ProtectedTicketsScreen = withEmployeePermission(MyTicketsScreen, EMPLOYEE_MODULES.TICKETS);
const ProtectedNotificationsScreen = withEmployeePermission(NotificationsScreen, EMPLOYEE_MODULES.NOTIFICATIONS);
const ProtectedTeamsFlow = withEmployeePermission(TeamsFlowNavigator, EMPLOYEE_MODULES.TEAMS);

export default function AppTabNavigator() {
  return (
    <KeyboardTabBarProvider>
      <Tab.Navigator
        backBehavior="history"
        tabBar={(props) => <FloatingTabBar {...props} />}
        screenOptions={({ navigation, route }) => ({
          header: () => <AppHeader navigation={navigation} title={getTabTitle(route.name)} />,
          sceneStyle: { backgroundColor: colors.navigation.screenBackground },
          tabBarHideOnKeyboard: true,
        })}
      >
        <Tab.Screen
          name={ROUTES.DASHBOARD}
          component={DashboardScreen}
          options={{
            title: 'Dashboard',
            tabBarLabel: 'Dashboard',
            tabBarAccessibilityLabel: 'Dashboard tab',
          }}
        />
        <Tab.Screen
          name={ROUTES.MY_ATTENDANCE}
          component={ProtectedAttendanceScreen}
          options={{
            title: 'My Attendance',
            tabBarLabel: 'Attendance',
            tabBarAccessibilityLabel: 'My Attendance tab',
          }}
        />
        <Tab.Screen
          name={ROUTES.EMPLOYEE_LEAVES}
          component={ProtectedLeavesScreen}
          options={{
            title: 'Employee Leaves',
            tabBarLabel: 'Leaves',
            tabBarAccessibilityLabel: 'Employee Leaves tab',
          }}
        />
        <Tab.Screen
          name={ROUTES.PROFILE}
          component={ProfileScreen}
          options={{
            title: 'Profile',
            tabBarLabel: 'Profile',
            tabBarAccessibilityLabel: 'Profile tab',
          }}
        />
        <Tab.Screen
          name={ROUTES.EDIT_EMPLOYEE}
          component={ProtectedEditEmployeeScreen}
          options={{
            title: 'Edit Employee',
            tabBarLabel: 'Edit Employee',
            tabBarButton: () => null,
          }}
        />
        <Tab.Screen
          name={ROUTES.MY_HOLIDAYS}
          component={ProtectedHolidaysScreen}
          options={{
            title: 'My Holidays',
            tabBarLabel: 'My Holidays',
            tabBarButton: () => null,
          }}
        />
        <Tab.Screen
          name={ROUTES.PAYSLIP}
          component={ProtectedPayslipScreen}
          options={{
            title: 'Payslip',
            tabBarLabel: 'Payslip',
            tabBarButton: () => null,
          }}
        />
        <Tab.Screen
          name={ROUTES.MY_TICKETS}
          component={ProtectedTicketsScreen}
          options={{
            title: 'My Tickets',
            tabBarLabel: 'My Tickets',
            tabBarButton: () => null,
          }}
        />
        <Tab.Screen
          name={ROUTES.NOTIFICATIONS}
          component={ProtectedNotificationsScreen}
          options={({ navigation }) => ({
            title: 'Notifications',
            tabBarLabel: 'Notifications',
            tabBarButton: () => null,
            header: () => (
              <AppHeader
                navigation={navigation}
                title="Notifications"
                showBackButton
                showNotificationButton={false}
              />
            ),
          })}
        />
        <Tab.Screen
          name={ROUTES.TEAMS_FLOW}
          component={ProtectedTeamsFlow}
          options={{
            title: 'Teams',
            tabBarLabel: 'Teams',
            headerShown: false,
            tabBarButton: () => null,
          }}
        />
      </Tab.Navigator>
    </KeyboardTabBarProvider>
  );
}
