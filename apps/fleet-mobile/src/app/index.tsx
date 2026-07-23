import { Redirect } from 'expo-router';

import { AuthLoadingScreen } from '@/features/auth/components/AuthLoadingScreen';
import { resolveAuthDestination } from '@/features/auth/authFlow';
import { useAuth } from '@/state/AuthProvider';

export default function SessionGateScreen() {
  const { state } = useAuth();

  if (state.status === 'bootstrapping') {
    return <AuthLoadingScreen />;
  }

  return <Redirect href={resolveAuthDestination(state) ?? '/(auth)/login'} />;
}
