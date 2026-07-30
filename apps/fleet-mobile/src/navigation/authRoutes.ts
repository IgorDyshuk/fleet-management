import type { Href } from 'expo-router';

import type { UserRole } from '@project-fleet/shared';

export type AuthenticatedScreenName =
  | 'driver'
  | 'logist'
  | 'admin'
  | 'dispatcher'
  | 'unsupported-role';

const roleRoutes = {
  driver: '/(app)/driver',
  logist: '/(app)/logist',
  admin: '/(app)/admin',
  dispatcher: '/(app)/dispatcher',
} as const satisfies Record<UserRole, Href>;

const roleScreenNames = {
  driver: 'driver',
  logist: 'logist',
  admin: 'admin',
  dispatcher: 'dispatcher',
} as const satisfies Record<UserRole, AuthenticatedScreenName>;

export const getAuthenticatedRoute = (role: UserRole): Href =>
  roleRoutes[role];

export const getAuthenticatedScreenName = (
  role: UserRole,
): AuthenticatedScreenName => roleScreenNames[role];
