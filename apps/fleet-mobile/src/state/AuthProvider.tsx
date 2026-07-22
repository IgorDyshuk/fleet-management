import {
  type ApiError,
  type AuthService,
  type DeviceIdentity,
  type LoginResult,
  type LogoutInput,
} from '@project-fleet/api-client';
import type { AuthState, AuthUser } from '@project-fleet/shared';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { normalizeApiError } from '@/services/api/normalizeApiError';
import {
  toAuthenticatedAuthState,
  toLoginResultAuthState,
} from '@/features/auth/authFlow';
import type {
  DemoAccountHint,
  DemoLoginCatalog,
} from '@/services/auth/demoLoginCatalog';

interface AuthContextValue {
  state: AuthState;
  currentUser: AuthUser | null;
  isReady: boolean;
  isBusy: boolean;
  error: ApiError | null;
  demoAccounts: readonly DemoAccountHint[];
  signIn(login: string, password: string): Promise<LoginResult | null>;
  completeFirstLogin(newPassword: string): Promise<AuthUser | null>;
  refreshSession(): Promise<AuthUser | null>;
  signOut(input: LogoutInput): Promise<boolean>;
  signOutAll(): Promise<boolean>;
  returnToLogin(): Promise<void>;
  clearError(): void;
}

interface AuthProviderProps {
  authService: AuthService;
  deviceIdentity: DeviceIdentity;
  demoLoginCatalog: DemoLoginCatalog | null;
  children: ReactNode;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const shouldInvalidateSession = (error: ApiError) =>
  error.kind === 'unauthorized' ||
  (error.kind === 'forbidden' && error.code === 'USER_INACTIVE');

const shouldExitFirstLogin = (error: ApiError) =>
  error.code === 'PASSWORD_CHANGE_TOKEN_EXPIRED' ||
  error.code === 'PASSWORD_CHANGE_TOKEN_INVALID' ||
  error.code === 'USER_INACTIVE' ||
  error.code === 'FIRST_LOGIN_REAUTHENTICATION_REQUIRED';

export function AuthProvider({
  authService,
  deviceIdentity,
  demoLoginCatalog,
  children,
}: AuthProviderProps) {
  const [state, setState] = useState<AuthState>({ status: 'bootstrapping' });
  const [pendingOperations, setPendingOperations] = useState(0);
  const [error, setError] = useState<ApiError | null>(null);
  const signInInFlightRef = useRef(false);
  const completeFirstLoginInFlightRef = useRef(false);
  const isBusy = pendingOperations > 0;
  const currentUser = state.status === 'authenticated' ? state.user : null;
  const isReady = state.status !== 'bootstrapping';
  const demoAccounts = useMemo(
    () => demoLoginCatalog?.listAccounts() ?? [],
    [demoLoginCatalog],
  );

  const beginOperation = useCallback(
    () => setPendingOperations((current) => current + 1),
    [],
  );
  const finishOperation = useCallback(
    () => setPendingOperations((current) => Math.max(0, current - 1)),
    [],
  );

  useEffect(() => {
    let cancelled = false;

    void authService
      .restoreSession()
      .then((user) => {
        if (!cancelled) {
          setState(
            user ? toAuthenticatedAuthState(user) : { status: 'signed_out' },
          );
        }
      })
      .catch((nextError: unknown) => {
        if (!cancelled) {
          setError(normalizeApiError(nextError));
          setState({ status: 'signed_out' });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authService]);

  const signIn = useCallback(
    async (login: string, password: string) => {
      if (signInInFlightRef.current) {
        return null;
      }

      signInInFlightRef.current = true;
      beginOperation();
      setError(null);

      try {
        const result = await authService.login({
          login,
          password,
          device: await deviceIdentity.getDeviceInfo(),
        });

        setState(toLoginResultAuthState(result));
        return result;
      } catch (nextError) {
        setError(normalizeApiError(nextError));
        setState({ status: 'signed_out' });
        return null;
      } finally {
        signInInFlightRef.current = false;
        finishOperation();
      }
    },
    [authService, beginOperation, deviceIdentity, finishOperation],
  );

  const completeFirstLogin = useCallback(
    async (newPassword: string) => {
      if (completeFirstLoginInFlightRef.current) {
        return null;
      }

      completeFirstLoginInFlightRef.current = true;
      beginOperation();
      setError(null);

      try {
        const user = await authService.completeFirstLogin({ newPassword });
        setState(toAuthenticatedAuthState(user));
        return user;
      } catch (nextError) {
        const normalizedError = normalizeApiError(nextError);
        setError(normalizedError);
        if (shouldExitFirstLogin(normalizedError)) {
          setState({ status: 'signed_out' });
        }
        return null;
      } finally {
        completeFirstLoginInFlightRef.current = false;
        finishOperation();
      }
    },
    [authService, beginOperation, finishOperation],
  );

  const refreshSession = useCallback(async () => {
    beginOperation();
    setError(null);

    try {
      const user = await authService.refresh();
      setState(toAuthenticatedAuthState(user));
      return user;
    } catch (nextError) {
      const normalizedError = normalizeApiError(nextError);
      setError(normalizedError);
      if (shouldInvalidateSession(normalizedError)) {
        setState({ status: 'signed_out' });
      }
      return null;
    } finally {
      finishOperation();
    }
  }, [authService, beginOperation, finishOperation]);

  const signOut = useCallback(
    async (input: LogoutInput) => {
      beginOperation();
      setError(null);

      try {
        await authService.logout(input);
        setState({ status: 'signed_out' });
        return true;
      } catch (nextError) {
        setError(normalizeApiError(nextError));
        return false;
      } finally {
        finishOperation();
      }
    },
    [authService, beginOperation, finishOperation],
  );

  const signOutAll = useCallback(async () => {
    beginOperation();
    setError(null);

    try {
      await authService.logoutAll();
      setState({ status: 'signed_out' });
      return true;
    } catch (nextError) {
      setError(normalizeApiError(nextError));
      return false;
    } finally {
      finishOperation();
    }
  }, [authService, beginOperation, finishOperation]);

  const clearError = useCallback(() => setError(null), []);
  const returnToLogin = useCallback(async () => {
    setError(null);
    try {
      await authService.cancelFirstLogin();
    } catch (nextError) {
      setError(normalizeApiError(nextError));
    }
    setState({ status: 'signed_out' });
  }, [authService]);

  const value = useMemo<AuthContextValue>(
    () => ({
      state,
      currentUser,
      isReady,
      isBusy,
      error,
      demoAccounts,
      signIn,
      completeFirstLogin,
      refreshSession,
      signOut,
      signOutAll,
      returnToLogin,
      clearError,
    }),
    [
      clearError,
      completeFirstLogin,
      currentUser,
      demoAccounts,
      error,
      isBusy,
      isReady,
      refreshSession,
      returnToLogin,
      signIn,
      signOut,
      signOutAll,
      state,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }

  return context;
}
