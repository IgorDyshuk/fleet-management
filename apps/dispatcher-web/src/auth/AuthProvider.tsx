import {
  normalizeApiError,
  type ApiError,
} from '@project-fleet/api-client';
import type { AuthState } from '@project-fleet/shared';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { useAppServices } from '../services/appServicesContext';
import { AuthContext, type AuthContextValue } from './authContext';

const shouldInvalidateSession = (error: ApiError) =>
  error.kind === 'unauthorized' ||
  (error.kind === 'forbidden' && error.code === 'USER_INACTIVE');

export function AuthProvider({ children }: { children: ReactNode }) {
  const { authService, deviceIdentity } = useAppServices();
  const [state, setState] = useState<AuthState>({ status: 'bootstrapping' });
  const [pendingOperations, setPendingOperations] = useState(0);
  const [error, setError] = useState<ApiError | null>(null);
  const isBusy = pendingOperations > 0;
  const currentUser = state.status === 'authenticated' ? state.user : null;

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
          setState(user ? { status: 'authenticated', user } : { status: 'signed_out' });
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
      beginOperation();
      setError(null);

      try {
        const result = await authService.login({
          login,
          password,
          device: await deviceIdentity.getDeviceInfo(),
        });
        setState(
          result.status === 'authenticated'
            ? { status: 'authenticated', user: result.user }
            : {
                status: 'password_change_required',
                user: result.user,
                login: result.login,
                expiresAt: result.expiresAt,
              },
        );
        return result;
      } catch (nextError) {
        setError(normalizeApiError(nextError));
        return null;
      } finally {
        finishOperation();
      }
    },
    [authService, beginOperation, deviceIdentity, finishOperation],
  );

  const completeFirstLogin = useCallback(
    async (newPassword: string) => {
      beginOperation();
      setError(null);

      try {
        const user = await authService.completeFirstLogin({
          newPassword,
          device: await deviceIdentity.getDeviceInfo(),
        });
        setState({ status: 'authenticated', user });
        return user;
      } catch (nextError) {
        setError(normalizeApiError(nextError));
        return null;
      } finally {
        finishOperation();
      }
    },
    [authService, beginOperation, deviceIdentity, finishOperation],
  );

  const refreshSession = useCallback(async () => {
    beginOperation();
    setError(null);

    try {
      const user = await authService.refresh();
      setState({ status: 'authenticated', user });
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

  const signOut = useCallback<AuthContextValue['signOut']>(
    async (input) => {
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
  const value = useMemo<AuthContextValue>(
    () => ({
      state,
      currentUser,
      isReady: state.status !== 'bootstrapping',
      isBusy,
      error,
      signIn,
      completeFirstLogin,
      refreshSession,
      signOut,
      signOutAll,
      clearError,
    }),
    [
      clearError,
      completeFirstLogin,
      currentUser,
      error,
      isBusy,
      refreshSession,
      signIn,
      signOut,
      signOutAll,
      state,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
