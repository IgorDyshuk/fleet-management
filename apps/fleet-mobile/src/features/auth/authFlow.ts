import type { LoginResult } from '@project-fleet/api-client';
import type {
  AuthSessionUser,
  AuthState,
  UserRole,
} from '@project-fleet/shared';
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
        login: result.login,
        expiresAt: result.expiresAt,
        passwordChangeFlow: result.passwordChangeFlow,
      };

export const ADMIN_PROFILE_COMPLETION_ROUTE =
  '/(app)/complete-admin-profile' as const satisfies Href;

type ResolverAuthState =
  | AuthState
  | { status: 'authenticated'; user?: AuthSessionUser | null };

const knownRoles = new Set<UserRole>([
  'admin',
  'driver',
  'logist',
  'dispatcher',
]);

const hasOnboardingProfile = (
  user: AuthSessionUser,
): user is Exclude<AuthSessionUser, { fullName: string }> =>
  'profileCompleted' in user;

/**
 * The one source of truth for every Auth transition: login, password change,
 * session restore, refresh and route guards all resolve the same destination.
 */
export const resolveAuthDestination = (
  state: ResolverAuthState,
): Href | null => {
  if (state.status === 'bootstrapping') {
    return null;
  }

  if (state.status === 'signed_out') {
    return '/(auth)/login';
  }

  if (state.status === 'password_change_required') {
    return state.passwordChangeFlow === 'available'
      ? '/(auth)/first-login'
      : '/(auth)/login';
  }

  const user = state.user;
  if (!user || !knownRoles.has(user.role)) {
    return '/(auth)/login';
  }

  if (
    user.role === 'admin' &&
    hasOnboardingProfile(user) &&
    !user.profileCompleted
  ) {
    return ADMIN_PROFILE_COMPLETION_ROUTE;
  }

  return getAuthenticatedRoute(user.role);
};

export const getAuthDestinationScreenName = (destination: Href | null) => {
  switch (destination) {
    case '/(app)/driver':
      return 'driver';
    case '/(app)/logist':
      return 'logist';
    case '/(app)/admin':
      return 'admin';
    case '/(app)/dispatcher':
      return 'dispatcher';
    case '/(app)/unsupported-role':
      return 'unsupported-role';
    case ADMIN_PROFILE_COMPLETION_ROUTE:
      return 'complete-admin-profile';
    case '/(auth)/login':
      return 'login';
    case '/(auth)/first-login':
      return 'first-login';
    default:
      return null;
  }
};

/** @deprecated Navigation is now driven declaratively by resolveAuthDestination. */
export const getLoginResultRoute = (result: LoginResult): Href =>
  resolveAuthDestination(toLoginResultAuthState(result)) ?? '/(auth)/login';
