import { Redirect, Stack, useSegments } from 'expo-router';

import { APP_SCREEN_TRANSITION_OPTIONS } from '@/constants/motion';
import { AuthLoadingScreen } from '@/features/auth/components/AuthLoadingScreen';
import { getAuthenticatedRoute } from '@/navigation/authRoutes';
import { useAuth } from '@/state/AuthProvider';

export default function AuthLayout() {
  const { state } = useAuth();
  const segments = useSegments();
  const currentScreen = segments.at(-1);

  if (state.status === 'bootstrapping') {
    return <AuthLoadingScreen />;
  }

  if (state.status === 'authenticated') {
    return <Redirect href={getAuthenticatedRoute(state.user.role)} />;
  }

  if (
    state.status === 'password_change_required' &&
    state.passwordChangeFlow === 'available' &&
    currentScreen !== 'first-login'
  ) {
    return <Redirect href="/(auth)/first-login" />;
  }

  if (
    (state.status === 'signed_out' ||
      (state.status === 'password_change_required' &&
        state.passwordChangeFlow === 'pending')) &&
    currentScreen === 'first-login'
  ) {
    return <Redirect href="/(auth)/login" />;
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
