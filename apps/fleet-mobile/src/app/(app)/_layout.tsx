import { Redirect, Stack, useSegments } from 'expo-router';

import { APP_SCREEN_TRANSITION_OPTIONS } from '@/constants/motion';
import { AuthLoadingScreen } from '@/features/auth/components/AuthLoadingScreen';
import {
  getAuthDestinationScreenName,
  resolveAuthDestination,
} from '@/features/auth/authFlow';
import { useAuth } from '@/state/AuthProvider';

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
  if (segments.at(-1) !== expectedScreen) {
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
      <Stack.Screen name="complete-admin-profile" />
      <Stack.Screen name="unsupported-role" />
    </Stack>
  );
}
