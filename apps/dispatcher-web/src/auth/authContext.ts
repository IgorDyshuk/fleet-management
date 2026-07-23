import type {
  ApiError,
  LoginResult,
  LogoutInput,
} from '@project-fleet/api-client';
import type { AuthSessionUser, AuthState } from '@project-fleet/shared';
import { createContext, useContext } from 'react';

export interface AuthContextValue {
  state: AuthState;
  currentUser: AuthSessionUser | null;
  isReady: boolean;
  isBusy: boolean;
  error: ApiError | null;
  signIn(login: string, password: string): Promise<LoginResult | null>;
  completeFirstLogin(newPassword: string): Promise<AuthSessionUser | null>;
  refreshSession(): Promise<AuthSessionUser | null>;
  signOut(input: LogoutInput): Promise<boolean>;
  signOutAll(): Promise<boolean>;
  clearError(): void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }

  return context;
}
