import React, { useState } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';

import { useAuth } from '../../features/auth/AuthContext';
import AdminNavigator from '../../features/admin/AdminNavigator';
import { SHOULD_INITIALIZE_NATIVE_PUSH } from '../../features/notifications/nativePushConfig';
import { shouldInitializeEmployeePush } from '../../features/notifications/pushSessionPolicy';
import AppLoader from '../../shared/components/AppLoader';
import AppDrawerNavigator from './AppDrawerNavigator';
import AuthNavigator from './AuthNavigator';
import { navigationRef } from './navigationRef';
import { ROUTES } from './routeNames';
import { getSessionNavigationTarget, SESSION_NAVIGATION_TARGETS } from './sessionNavigation';

const Stack = createStackNavigator();
const PushNotificationManager = SHOULD_INITIALIZE_NATIVE_PUSH
  ? require('../../features/notifications/PushNotificationManager').default
  : null;

function AuthenticatedNavigator() {
  return (
    <Stack.Navigator>
      <Stack.Screen
        name={ROUTES.APP_DRAWER}
        component={AppDrawerNavigator}
        options={{ headerShown: false }}
      />
    </Stack.Navigator>
  );
}

export default function RootNavigator() {
  const { accountType, isAuthenticated, isInitializing } = useAuth();
  const [navigationReady, setNavigationReady] = useState(false);
  const [navigationStateVersion, setNavigationStateVersion] = useState(0);

  if (isInitializing) {
    return <AppLoader />;
  }

  const navigationTarget = getSessionNavigationTarget(isAuthenticated, accountType);
  const authenticatedContent = navigationTarget === SESSION_NAVIGATION_TARGETS.ADMIN
    ? <AdminNavigator />
    : <AuthenticatedNavigator />;
  const shouldRenderPushManager = Boolean(
    PushNotificationManager && shouldInitializeEmployeePush(isAuthenticated, accountType)
  );

  return (
    <>
      <NavigationContainer
        ref={navigationRef}
        onReady={() => {
          setNavigationReady(true);
          setNavigationStateVersion((value) => value + 1);
        }}
        onStateChange={() => setNavigationStateVersion((value) => value + 1)}
      >
        {navigationTarget === SESSION_NAVIGATION_TARGETS.LOGIN
          ? <AuthNavigator />
          : authenticatedContent}
      </NavigationContainer>
      {shouldRenderPushManager ? (
        <PushNotificationManager
          navigationReady={navigationReady}
          navigationStateVersion={navigationStateVersion}
        />
      ) : null}
    </>
  );
}
