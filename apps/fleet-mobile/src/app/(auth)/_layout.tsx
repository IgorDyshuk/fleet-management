import { Redirect, Stack, useSegments } from 'expo-router';

import { APP_SCREEN_TRANSITION_OPTIONS } from '@/constants/motion';
import { AuthLoadingScreen } from '@/features/auth/components/AuthLoadingScreen';
import {
  getAuthDestinationScreenName,
  resolveAuthDestination,
} from '@/features/auth/authFlow';
import { useAuth } from '@/state/AuthProvider';

export default function AuthLayout() {
  const { state } = useAuth();
  const segments = useSegments();
  const currentScreen = segments.at(-1);

  if (state.status === 'bootstrapping') {
    return <AuthLoadingScreen />;
  }

  const destination = resolveAuthDestination(state);
  const destinationScreen = getAuthDestinationScreenName(destination);
  if (destination && destinationScreen !== currentScreen) {
    return <Redirect href={destination} />;
  }

  return (
    <Stack
      screenOptions={{
        ...APP_SCREEN_TRANSITION_OPTIONS,
        headerShown: false,
      }}
    >
      <Stack.Screen name="login" />
      <Stack.Screen name="first-login" />
    </Stack>
  );
}
