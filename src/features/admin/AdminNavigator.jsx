import React from 'react';
import { createStackNavigator } from '@react-navigation/stack';

import { ROUTES } from '../../app/navigation/routeNames';
import { colors } from '../../theme';
import AdminDashboardScreen from './AdminDashboardScreen';

const Stack = createStackNavigator();

export default function AdminNavigator() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false, cardStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name={ROUTES.ADMIN_DASHBOARD} component={AdminDashboardScreen} />
    </Stack.Navigator>
  );
}
