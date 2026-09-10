import { Redirect, Stack, useSegments } from 'expo-router';

import { APP_SCREEN_TRANSITION_OPTIONS } from '@/constants/motion';
import { AuthLoadingScreen } from '@/features/auth/components/AuthLoadingScreen';
import {
  getAuthDestinationScreenName,
  resolveAuthDestination,
} from '@/features/auth/authFlow';
import { useAuth } from '@/state/AuthProvider';

const isExpectedScreenActive = (
  expectedScreen: string | null,
  segments: readonly string[],
) => {
  if (!expectedScreen) {
    return false;
  }

  if (expectedScreen === 'admin') {
    return segments.includes('admin');
  }

  if (expectedScreen === 'dispatcher') {
    return segments.includes('dispatcher');
  }

  if (expectedScreen === 'logist') {
    return segments.includes('logist');
  }

  return segments.at(-1) === expectedScreen;
};

export default function AuthenticatedLayout() {
  const { state } = useAuth();
  const segments = useSegments();

  if (state.status === 'bootstrapping') {
    return <AuthLoadingScreen />;
  }

  const destination = resolveAuthDestination(state);
  const expectedScreen = getAuthDestinationScreenName(destination);
  if (!destination) {
    return <Redirect href="/" />;
  }
  if (!isExpectedScreenActive(expectedScreen, segments)) {
    return <Redirect href={destination} />;
  }

  return (
    <Stack
      screenOptions={{
        ...APP_SCREEN_TRANSITION_OPTIONS,
        headerShown: false,
      }}
    >
      <Stack.Screen name="driver" />
      <Stack.Screen name="logist" />
      <Stack.Screen name="admin" />
      <Stack.Screen name="admin/account" />
      <Stack.Screen
        name="admin/people/create"
        options={{ gestureEnabled: false }}
      />
      <Stack.Screen name="admin/people/[userId]" />
      <Stack.Screen name="admin/people/[userId]/history" />
      <Stack.Screen name="admin/people/[userId]/completed-orders" />
      <Stack.Screen
        name="admin/people/[userId]/edit"
        options={{ gestureEnabled: false }}
      />
      <Stack.Screen
        name="admin/vehicles/create"
        options={{ gestureEnabled: false }}
      />
      <Stack.Screen name="admin/vehicles/[vehicleId]" />
      <Stack.Screen name="admin/vehicles/[vehicleId]/history" />
      <Stack.Screen name="admin/vehicles/[vehicleId]/completed-orders" />
      <Stack.Screen
        name="admin/vehicles/[vehicleId]/edit"
        options={{ gestureEnabled: false }}
      />
      <Stack.Screen name="admin/orders/[orderId]" />
      <Stack.Screen name="admin/orders/[orderId]/history" />
      <Stack.Screen name="dispatcher" />
      <Stack.Screen name="dispatcher/orders/create" />
      <Stack.Screen name="dispatcher/orders/[orderId]" />
      <Stack.Screen name="dispatcher/orders/[orderId]/edit" />
      <Stack.Screen name="dispatcher/orders/[orderId]/history" />
      <Stack.Screen name="logist/orders/[orderId]" />
      <Stack.Screen name="logist/orders/[orderId]/assign" />
      <Stack.Screen name="logist/orders/[orderId]/conditions" />
      <Stack.Screen name="logist/orders/[orderId]/vehicles" />
      <Stack.Screen name="logist/orders/[orderId]/confirm" />
      <Stack.Screen name="logist/orders/[orderId]/result" />
      <Stack.Screen name="logist/orders/[orderId]/waiting" />
      <Stack.Screen name="logist/orders/[orderId]/accepted" />
      <Stack.Screen name="logist/orders/[orderId]/urgent-response" />
      <Stack.Screen name="logist/orders/[orderId]/history" />
      <Stack.Screen name="logist/resources/[vehicleId]" />
      <Stack.Screen name="logist/resources/[vehicleId]/history" />
      <Stack.Screen name="logist/resources/[vehicleId]/completed-orders" />
      <Stack.Screen
        name="logist/resources/[vehicleId]/edit"
        options={{ gestureEnabled: false }}
      />
      <Stack.Screen name="logist/resources/drivers/[userId]" />
      <Stack.Screen name="logist/resources/drivers/[userId]/history" />
      <Stack.Screen name="logist/resources/drivers/[userId]/completed-orders" />
      <Stack.Screen
        name="logist/resources/drivers/[userId]/edit"
        options={{ gestureEnabled: false }}
      />
      <Stack.Screen name="admin/attention-events" />
      <Stack.Screen name="admin/events" />
      <Stack.Screen name="complete-admin-profile" />
      <Stack.Screen name="unsupported-role" />
    </Stack>
  );
}
