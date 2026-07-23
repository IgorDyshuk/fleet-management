import type { LoginResult } from '@project-fleet/api-client';
import type { AuthSessionUser, AuthState } from '@project-fleet/shared';
import type { Href } from 'expo-router';

import { getAuthenticatedRoute } from '../../navigation/authRoutes.ts';

/** Pure Auth state and destination decisions shared by the provider and Login UI. */
export const toAuthenticatedAuthState = (user: AuthSessionUser): AuthState => ({
  status: 'authenticated',
  user,
});

export const toLoginResultAuthState = (result: LoginResult): AuthState =>
  result.status === 'authenticated'
    ? toAuthenticatedAuthState(result.user)
    : {
        status: 'password_change_required',
        user: result.user,
        expiresAt: result.expiresAt,
        passwordChangeFlow: result.passwordChangeFlow,
      };

export const getLoginResultRoute = (result: LoginResult): Href => {
  if (result.status === 'authenticated') {
    return getAuthenticatedRoute(result.user.role);
  }

  return result.passwordChangeFlow === 'available'
    ? '/(auth)/first-login'
    : '/(auth)/login';
};
