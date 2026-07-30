import type { AuthSessionUser, AuthUser } from '@project-fleet/shared';

import type { DeviceInfo } from './device.ts';

export interface LoginInput {
  login: string;
  password: string;
  device: DeviceInfo;
}

export type LoginResult =
  | {
      status: 'authenticated';
      user: AuthSessionUser;
    }
  | {
      status: 'password_change_required';
      user: AuthSessionUser | null;
      /** Login value shown during the unauthenticated password-change flow. */
      login: string;
      expiresAt: string;
      /** Whether the current client can complete the mandatory password flow. */
      passwordChangeFlow?: 'available' | 'pending';
    };

export interface CompleteFirstLoginInput {
  newPassword: string;
  device: DeviceInfo;
}

/** Domain input only. Its final HTTP DTO will be confirmed during API integration. */
export interface CompleteAdminProfileInput {
  firstName: string;
  lastName: string;
  phone: string;
  /** Null means that the administrator did not provide an email contact. */
  email: string | null;
}

export type ActiveShiftHandling = 'none' | 'preserve';

export interface LogoutInput {
  activeShiftHandling: ActiveShiftHandling;
  expectedActiveShiftId?: string;
}

export interface LogoutResult {
  loggedOut: true;
  activeShiftPreserved: boolean;
  activeShiftId: string | null;
}

export interface LogoutAllResult {
  loggedOut: true;
  sessionsRevoked: number;
}

/** High-level auth port. Token handling remains an implementation detail. */
export interface AuthService {
  login(input: LoginInput): Promise<LoginResult>;
  completeFirstLogin(input: CompleteFirstLoginInput): Promise<AuthSessionUser>;
  completeProfile(input: CompleteAdminProfileInput): Promise<AuthUser>;
  /** Discards only the short-lived first-login challenge, never a normal session. */
  cancelFirstLogin(): Promise<void>;
  restoreSession(): Promise<AuthSessionUser | null>;
  refresh(): Promise<AuthSessionUser>;
  getMe(): Promise<AuthSessionUser>;
  /** Clears local credentials after a business command already revoked the server session. */
  clearLocalSession(): Promise<void>;
  logout(input: LogoutInput): Promise<LogoutResult>;
  logoutAll(): Promise<LogoutAllResult>;
}
