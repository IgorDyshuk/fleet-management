import { Redirect } from 'expo-router';

import { AuthLoadingScreen } from '@/features/auth/components/AuthLoadingScreen';
import { getAuthenticatedRoute } from '@/navigation/authRoutes';
import { useAuth } from '@/state/AuthProvider';

export default function SessionGateScreen() {
  const { state } = useAuth();

  if (state.status === 'bootstrapping') {
    return <AuthLoadingScreen />;
  }

  if (state.status === 'signed_out') {
    return <Redirect href="/(auth)/login" />;
  }

  if (state.status === 'password_change_required') {
    return (
      <Redirect
        href={
          state.passwordChangeFlow === 'available'
            ? '/(auth)/first-login'
            : '/(auth)/login'
        }
      />
    );
  }

  return <Redirect href={getAuthenticatedRoute(state.user.role)} />;
}
