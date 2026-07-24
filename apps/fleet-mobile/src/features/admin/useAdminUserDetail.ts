import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  AdminUsersActionError,
  type AdminUserDetail,
  type AdminUsersService,
  type AdminWorkerRole,
  type ResetPasswordResult,
} from './adminUsersModel';
import { normalizeApiError } from '@/services/api/normalizeApiError';
import { useAppError } from '@/state/AppErrorProvider';

export type AdminUserDetailStatus =
  | 'error'
  | 'loading'
  | 'not_found'
  | 'refreshing'
  | 'success';

export type AdminUserActionName =
  | 'activate'
  | 'deactivate'
  | 'reset_password'
  | 'update_role';

export type AdminUserDetailState =
  | {
      actionError: string | null;
      actionLoading: AdminUserActionName | null;
      error: Error;
      status: 'error';
      user: AdminUserDetail | null;
    }
  | {
      actionError: string | null;
      actionLoading: AdminUserActionName | null;
      error: null;
      status: Exclude<AdminUserDetailStatus, 'error'>;
      user: AdminUserDetail | null;
    };

export type UseAdminUserDetailResult = AdminUserDetailState & {
  activateUser(): Promise<AdminUserDetail | null>;
  clearActionError(): void;
  deactivateUser(): Promise<AdminUserDetail | null>;
  refresh(): Promise<void>;
  resetPassword(): Promise<ResetPasswordResult | null>;
  updateUserRole(role: AdminWorkerRole): Promise<AdminUserDetail | null>;
};

const toError = (error: unknown) =>
  error instanceof Error ? error : new Error('Unknown error');

const isVersionConflict = (error: unknown) =>
  (error instanceof AdminUsersActionError ||
    (typeof error === 'object' && error !== null && 'code' in error)) &&
  error.code === 'VERSION_CONFLICT';

const getActionErrorMessage = (error: unknown) => {
  if (
    error instanceof AdminUsersActionError &&
    error.code === 'ACTIVE_SHIFT_CONFLICT'
  ) {
    return error.message;
  }

  if (isVersionConflict(error)) {
    return 'Дані користувача вже змінено. Актуальні дані завантажено повторно.';
  }

  return 'Не вдалося виконати дію. Спробуйте ще раз.';
};

export function useAdminUserDetail(
  userId: string,
  reloadKey = 0,
  service: AdminUsersService,
): UseAdminUserDetailResult {
  const { reportError } = useAppError();
  const [state, setState] = useState<AdminUserDetailState>({
    actionError: null,
    actionLoading: null,
    error: null,
    status: 'loading',
    user: null,
  });
  const actionInFlightRef = useRef(false);

  const loadUser = useCallback(
    async (mode: 'loading' | 'refreshing') => {
      setState((current) => ({
        actionError: null,
        actionLoading: current.actionLoading,
        error: null,
        status: mode,
        user: current.user,
      }));

      try {
        const user = await service.getUserById(userId);
        setState({
          actionError: null,
          actionLoading: null,
          error: null,
          status: user ? 'success' : 'not_found',
          user,
        });
      } catch (error) {
        reportError(normalizeApiError(error));
        setState((current) => ({
          actionError: null,
          actionLoading: null,
          error: toError(error),
          status: 'error',
          user: current.user,
        }));
      }
    },
    [reportError, service, userId],
  );

  useEffect(() => {
    let isCancelled = false;

    const loadInitialUser = async () => {
      setState((current) => ({
        actionError: null,
        actionLoading: null,
        error: null,
        status: 'loading',
        user: current.user?.id === userId ? current.user : null,
      }));

      try {
        const user = await service.getUserById(userId);
        if (!isCancelled) {
          setState({
            actionError: null,
            actionLoading: null,
            error: null,
            status: user ? 'success' : 'not_found',
            user,
          });
        }
      } catch (error) {
        if (!isCancelled) {
          reportError(normalizeApiError(error));
          setState((current) => ({
            actionError: null,
            actionLoading: null,
            error: toError(error),
            status: 'error',
            user: current.user,
          }));
        }
      }
    };

    void loadInitialUser();

    return () => {
      isCancelled = true;
    };
  }, [reloadKey, reportError, service, userId]);

  const clearActionError = useCallback(() => {
    setState((current) => ({ ...current, actionError: null }));
  }, []);

  const runAction = useCallback(
    async <Result,>(
      actionName: AdminUserActionName,
      command: () => Promise<Result>,
      getUser: (result: Result) => AdminUserDetail,
    ) => {
      if (actionInFlightRef.current) {
        return null;
      }

      actionInFlightRef.current = true;
      setState((current) => ({
        ...current,
        actionError: null,
        actionLoading: actionName,
      }));

      try {
        const result = await command();
        const user = getUser(result);
        setState({
          actionError: null,
          actionLoading: null,
          error: null,
          status: 'success',
          user,
        });
        return result;
      } catch (error) {
        reportError(normalizeApiError(error));
        if (isVersionConflict(error)) {
          await loadUser('refreshing');
        }
        setState((current) => ({
          ...current,
          actionError: getActionErrorMessage(error),
          actionLoading: null,
        }));
        return null;
      } finally {
        actionInFlightRef.current = false;
      }
    },
    [loadUser, reportError],
  );

  const refresh = useCallback(() => loadUser('refreshing'), [loadUser]);

  const resetPassword = useCallback(
    () =>
      runAction(
        'reset_password',
        () => service.resetPassword(userId),
        (result) => result.user ?? state.user ?? (() => {
          throw new Error('Current worker is unavailable.');
        })(),
      ),
    [runAction, service, state.user, userId],
  );

  const updateUserRole = useCallback(
    (role: AdminWorkerRole) => {
      if (state.user?.role === role) {
        return Promise.resolve(state.user);
      }

      return runAction(
        'update_role',
        () => service.updateUserRole(userId, role, state.user?.version),
        (user) => user,
      );
    },
    [runAction, service, state.user, userId],
  );

  const deactivateUser = useCallback(
    () =>
      runAction(
        'deactivate',
        () => service.deactivateUser(userId, state.user?.version),
        (user) => user,
      ),
    [runAction, service, state.user?.version, userId],
  );

  const activateUser = useCallback(
    () =>
      runAction(
        'activate',
        () => service.activateUser(userId, state.user?.version),
        (user) => user,
      ),
    [runAction, service, state.user?.version, userId],
  );

  return useMemo(
    () => ({
      ...state,
      activateUser,
      clearActionError,
      deactivateUser,
      refresh,
      resetPassword,
      updateUserRole,
    }),
    [
      activateUser,
      clearActionError,
      deactivateUser,
      refresh,
      resetPassword,
      state,
      updateUserRole,
    ],
  );
}
