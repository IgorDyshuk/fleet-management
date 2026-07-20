import { Redirect, Stack, useSegments } from 'expo-router';

import { APP_SCREEN_TRANSITION_OPTIONS } from '@/constants/motion';
import { AuthLoadingScreen } from '@/features/auth/components/AuthLoadingScreen';
import {
  getAuthenticatedRoute,
  getAuthenticatedScreenName,
} from '@/navigation/authRoutes';
import { useAuth } from '@/state/AuthProvider';

export default function AuthenticatedLayout() {
  const { state } = useAuth();
  const segments = useSegments();

  if (state.status === 'bootstrapping') {
    return <AuthLoadingScreen />;
  }

  if (state.status !== 'authenticated') {
    return <Redirect href="/" />;
  }

  const expectedScreen = getAuthenticatedScreenName(state.user.role);
  if (segments.at(-1) !== expectedScreen) {
    return <Redirect href={getAuthenticatedRoute(state.user.role)} />;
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
      <Stack.Screen name="unsupported-role" />
    </Stack>
  );
}
