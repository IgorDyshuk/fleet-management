import {
  ApiError,
  type AuthService,
  type CompleteAdminProfileInput,
  type DeviceIdentity,
  type LoginResult,
  type LogoutInput,
} from '@project-fleet/api-client';
import type { AuthSessionUser, AuthState, AuthUser } from '@project-fleet/shared';
import { AppState } from 'react-native';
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

import { useAppServices } from './AppServicesProvider';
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
  currentUser: AuthSessionUser | null;
  isReady: boolean;
  isBusy: boolean;
  error: ApiError | null;
  demoAccounts: readonly DemoAccountHint[];
  signIn(login: string, password: string): Promise<LoginResult | null>;
  completeFirstLogin(newPassword: string): Promise<AuthSessionUser | null>;
  completeProfile(input: CompleteAdminProfileInput): Promise<AuthUser | null>;
  completeExternalSignOut(): Promise<void>;
  refreshSession(): Promise<AuthSessionUser | null>;
  signOut(input: LogoutInput): Promise<boolean>;
  signOutAll(): Promise<boolean>;
  resetDemoScenario(): Promise<boolean>;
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
  (error.kind === 'forbidden' && error.code === 'USER_INACTIVE') ||
  error.code === 'AUTH_SESSION_CLEANUP_FAILED';

const shouldExitFirstLogin = (error: ApiError) =>
  error.code === 'PASSWORD_CHANGE_TOKEN_EXPIRED' ||
  error.code === 'PASSWORD_CHANGE_TOKEN_INVALID' ||
  error.code === 'USER_INACTIVE' ||
  error.code === 'USER_DELETED' ||
  error.code === 'FIRST_LOGIN_REAUTHENTICATION_REQUIRED';

export function AuthProvider({
  authService,
  deviceIdentity,
  demoLoginCatalog,
  children,
}: AuthProviderProps) {
  const { realtime } = useAppServices();
  const [state, setState] = useState<AuthState>({ status: 'bootstrapping' });
  const [pendingOperations, setPendingOperations] = useState(0);
  const [error, setError] = useState<ApiError | null>(null);
  const signInInFlightRef = useRef(false);
  const completeFirstLoginInFlightRef = useRef(false);
  const completeProfileInFlightRef = useRef(false);
  const signOutInFlightRef = useRef<Promise<boolean> | null>(null);
  const signOutAllInFlightRef = useRef<Promise<boolean> | null>(null);
  const authOperationEpochRef = useRef(0);
  const isBusy = pendingOperations > 0;
  const currentUser = state.status === 'authenticated' ? state.user : null;
  const isReady = state.status !== 'bootstrapping';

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
    const authOperationEpoch = authOperationEpochRef.current;

    void authService
      .restoreSession()
      .then((user) => {
        if (
          !cancelled &&
          authOperationEpoch === authOperationEpochRef.current
        ) {
          setState(
            user ? toAuthenticatedAuthState(user) : { status: 'signed_out' },
          );
        }
      })
      .catch((nextError: unknown) => {
        if (
          !cancelled &&
          authOperationEpoch === authOperationEpochRef.current
        ) {
          setError(normalizeApiError(nextError));
          setState({ status: 'signed_out' });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authService]);

  useEffect(() => {
    if (!realtime || !currentUser?.id) return;
    return realtime.subscribe(async (batch) => {
      if (!batch.resync && !batch.resources.some((resource) => resource.kind === 'user' && resource.id === currentUser?.id)) return;
      const epoch = authOperationEpochRef.current;
      const user = await authService.restoreSession();
      if (epoch === authOperationEpochRef.current) setState(user ? toAuthenticatedAuthState(user) : { status: 'signed_out' });
    });
  }, [realtime, currentUser?.id, authService]);

  const accessUserId = state.status === 'authenticated' || state.status === 'password_change_required'
    ? state.user?.id ?? null : null;
  useEffect(() => {
    const monitored = authService as AuthService & {
      checkAccess?(userId?: string): Promise<void>;
      accessPollingIntervalMs?: number;
    };
    if (realtime || !accessUserId || !monitored.checkAccess || !monitored.accessPollingIntervalMs) return;
    let cancelled = false;
    let inFlight = false;
    const check = async () => {
      if (inFlight || AppState.currentState !== 'active') return;
      inFlight = true;
      const epoch = authOperationEpochRef.current;
      try {
        await monitored.checkAccess?.(accessUserId);
      } catch (nextError) {
        const normalized = normalizeApiError(nextError);
        if (
          !cancelled && epoch === authOperationEpochRef.current &&
          normalized.code === 'USER_DELETED'
        ) {
          authOperationEpochRef.current += 1;
          setError(normalized);
          setState({ status: 'signed_out' });
        }
      } finally {
        inFlight = false;
      }
    };
    void check();
    const timer = setInterval(() => void check(), monitored.accessPollingIntervalMs);
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') void check();
    });
    return () => {
      cancelled = true;
      clearInterval(timer);
      subscription.remove();
    };
  }, [accessUserId, authService, state.status, realtime]);

  const signIn = useCallback(
    async (login: string, password: string) => {
      if (signInInFlightRef.current) {
        return null;
      }

      signInInFlightRef.current = true;
      authOperationEpochRef.current += 1;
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
      authOperationEpochRef.current += 1;
      beginOperation();
      setError(null);

      try {
        const user = await authService.completeFirstLogin({
          newPassword,
          device: await deviceIdentity.getDeviceInfo(),
        });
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
    [authService, beginOperation, deviceIdentity, finishOperation],
  );

  const completeProfile = useCallback(
    async (input: CompleteAdminProfileInput) => {
      if (completeProfileInFlightRef.current) {
        return null;
      }

      if (
        state.status !== 'authenticated' ||
        state.user.role !== 'admin' ||
        !('profileCompleted' in state.user) ||
        state.user.profileCompleted
      ) {
        setError(
          new ApiError({
            kind: 'forbidden',
            code: 'PROFILE_COMPLETION_NOT_AVAILABLE',
            message: 'Administrator profile completion is not available.',
            status: 403,
          }),
        );
        return null;
      }

      completeProfileInFlightRef.current = true;
      authOperationEpochRef.current += 1;
      beginOperation();
      setError(null);

      try {
        const user = await authService.completeProfile(input);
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
        completeProfileInFlightRef.current = false;
        finishOperation();
      }
    },
    [authService, beginOperation, finishOperation, state],
  );

  const refreshSession = useCallback(async () => {
    const authOperationEpoch = authOperationEpochRef.current;
    beginOperation();
    setError(null);

    try {
      const user = await authService.refresh();
      if (authOperationEpoch === authOperationEpochRef.current) {
        setState(toAuthenticatedAuthState(user));
      }
      return user;
    } catch (nextError) {
      const normalizedError = normalizeApiError(nextError);
      if (authOperationEpoch === authOperationEpochRef.current) {
        setError(normalizedError);
      }
      if (
        authOperationEpoch === authOperationEpochRef.current &&
        shouldInvalidateSession(normalizedError)
      ) {
        setState({ status: 'signed_out' });
      }
      return null;
    } finally {
      finishOperation();
    }
  }, [authService, beginOperation, finishOperation]);

  const completeExternalSignOut = useCallback(async () => {
    authOperationEpochRef.current += 1;
    beginOperation();
    setError(null);

    try {
      await authService.clearLocalSession();
      setState({ status: 'signed_out' });
    } catch (nextError) {
      setError(normalizeApiError(nextError));
      setState({ status: 'signed_out' });
    } finally {
      finishOperation();
    }
  }, [authService, beginOperation, finishOperation]);

  const signOut = useCallback(
    async (input: LogoutInput) => {
      if (signOutInFlightRef.current) {
        return signOutInFlightRef.current;
      }

      authOperationEpochRef.current += 1;
      const signOutOperation = (async () => {
        beginOperation();
        setError(null);

        try {
          await authService.logout(input);
          setState({ status: 'signed_out' });
          return true;
        } catch (nextError) {
          const normalizedError = normalizeApiError(nextError);
          setError(normalizedError);
          if (shouldInvalidateSession(normalizedError)) {
            setState({ status: 'signed_out' });
            return true;
          }
          return false;
        } finally {
          finishOperation();
        }
      })();

      signOutInFlightRef.current = signOutOperation;
      try {
        return await signOutOperation;
      } finally {
        signOutInFlightRef.current = null;
      }
    },
    [
      authService,
      beginOperation,
      finishOperation,
    ],
  );

  const signOutAll = useCallback(async () => {
    if (signOutAllInFlightRef.current) {
      return signOutAllInFlightRef.current;
    }

    authOperationEpochRef.current += 1;
    const signOutAllOperation = (async () => {
      beginOperation();
      setError(null);

      try {
        await authService.logoutAll();
        setState({ status: 'signed_out' });
        return true;
      } catch (nextError) {
        const normalizedError = normalizeApiError(nextError);
        setError(normalizedError);
        if (shouldInvalidateSession(normalizedError)) {
          setState({ status: 'signed_out' });
          return true;
        }
        return false;
      } finally {
        finishOperation();
      }
    })();

    signOutAllInFlightRef.current = signOutAllOperation;
    try {
      return await signOutAllOperation;
    } finally {
      signOutAllInFlightRef.current = null;
    }
  }, [authService, beginOperation, finishOperation]);

  const resetDemoScenario = useCallback(async () => {
    if (!demoLoginCatalog) {
      return false;
    }

    authOperationEpochRef.current += 1;
    beginOperation();
    setError(null);
    try {
      await demoLoginCatalog.resetScenario();
      setState({ status: 'signed_out' });
      return true;
    } catch (nextError) {
      setError(normalizeApiError(nextError));
      return false;
    } finally {
      finishOperation();
    }
  }, [beginOperation, demoLoginCatalog, finishOperation]);

  const clearError = useCallback(() => setError(null), []);
  const returnToLogin = useCallback(async () => {
    authOperationEpochRef.current += 1;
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
      demoAccounts: demoLoginCatalog ? demoLoginCatalog.listAccounts() : [],
      signIn,
      completeFirstLogin,
      completeProfile,
      completeExternalSignOut,
      refreshSession,
      signOut,
      signOutAll,
      resetDemoScenario,
      returnToLogin,
      clearError,
    }),
    [
      clearError,
      completeExternalSignOut,
      completeProfile,
      completeFirstLogin,
      currentUser,
      demoLoginCatalog,
      error,
      isBusy,
      isReady,
      refreshSession,
      resetDemoScenario,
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
