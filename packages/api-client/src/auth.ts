import type { AuthUser } from '@project-fleet/shared';

import type { DeviceInfo } from './device.ts';

export interface LoginInput {
  login: string;
  password: string;
  device: DeviceInfo;
}

export type LoginResult =
  | {
      status: 'authenticated';
      user: AuthUser;
    }
  | {
      status: 'password_change_required';
      user: AuthUser;
      expiresAt: string;
      /** Whether the current client can complete the mandatory password flow. */
      passwordChangeFlow?: 'available' | 'pending';
    };

export interface CompleteFirstLoginInput {
  newPassword: string;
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
  completeFirstLogin(input: CompleteFirstLoginInput): Promise<AuthUser>;
  /** Discards only the short-lived first-login challenge, never a normal session. */
  cancelFirstLogin(): Promise<void>;
  restoreSession(): Promise<AuthUser | null>;
  refresh(): Promise<AuthUser>;
  getMe(): Promise<AuthUser>;
  logout(input: LogoutInput): Promise<LogoutResult>;
  logoutAll(): Promise<LogoutAllResult>;
}
