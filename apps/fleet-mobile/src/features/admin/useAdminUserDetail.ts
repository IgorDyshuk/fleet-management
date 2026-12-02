import { useRealtimeInvalidation } from '@/state/useRealtimeInvalidation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  AdminUsersActionError,
  type AdminUserDetail,
  type AdminUsersService,
  type AdminWorkerRole,
  type ResetPasswordResult,
  type DeleteAdminUserInput,
  type DeleteAdminUserResult,
  canUseAdminUsersCapability,
} from './adminUsersModel';
import { normalizeApiError } from '@/services/api/normalizeApiError';
import { useUserHistoryStore } from '@/state/UserHistoryProvider';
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
  | 'delete'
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
  deleteUser(): Promise<DeleteAdminUserResult | null>;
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
    error instanceof Error &&
    'code' in error &&
    ['ACTIVE_SHIFT_CONFLICT', 'USER_DELETION_BLOCKED', 'FORBIDDEN_ROLE'].includes(String(error.code))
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
  const historyStore = useUserHistoryStore(service);
  const [state, setState] = useState<AdminUserDetailState>({
    actionError: null,
    actionLoading: null,
    error: null,
    status: 'loading',
    user: null,
  });
  const actionInFlightRef = useRef(false);
  const scopeRef = useRef(0);
  const readEpochRef = useRef(0);
  const deletionInputRef = useRef<{
    userId: string; input: DeleteAdminUserInput;
  } | null>(null);

  const loadUser = useCallback(
    async (mode: 'loading' | 'refreshing', allowDuringAction = false) => {
      if (actionInFlightRef.current && !allowDuringAction) return;
      const epoch = ++readEpochRef.current;
      const scope = scopeRef.current;
      setState((current) => ({
        actionError: null,
        actionLoading: current.actionLoading,
        error: null,
        status: mode,
        user: current.user,
      }));

      try {
        const historyRevision = historyStore.getRevision(userId);
        const user = await service.getUserById(userId);
        if (scope !== scopeRef.current || epoch !== readEpochRef.current) return;
        historyStore.seed(userId, user, historyRevision);
        setState({
          actionError: null,
          actionLoading: null,
          error: null,
          status: user ? 'success' : 'not_found',
          user,
        });
      } catch (error) {
        if (scope !== scopeRef.current || epoch !== readEpochRef.current) return;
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
    [historyStore, reportError, service, userId],
  );

  useEffect(() => {
    let isCancelled = false;
    scopeRef.current += 1;
    const epoch = ++readEpochRef.current;

    const loadInitialUser = async () => {
      setState((current) => ({
        actionError: null,
        actionLoading: null,
        error: null,
        status: 'loading',
        user: current.user?.id === userId ? current.user : null,
      }));

      try {
        const historyRevision = historyStore.getRevision(userId);
        const user = await service.getUserById(userId);
        if (!isCancelled && epoch === readEpochRef.current) {
          historyStore.seed(userId, user, historyRevision);
          setState({
            actionError: null,
            actionLoading: null,
            error: null,
            status: user ? 'success' : 'not_found',
            user,
          });
        }
      } catch (error) {
        if (!isCancelled && epoch === readEpochRef.current) {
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
      scopeRef.current += 1;
    };
  }, [historyStore, reloadKey, reportError, service, userId]);

  useEffect(() => historyStore.subscribe(() => {
    const entry = historyStore.getEntry(userId);
    if (!entry.data || entry.stale) return;
    const data = entry.data;
    setState(current => current.user?.id === userId
      ? { ...current, user: { ...current.user, activity: data.activity } }
      : current);
  }), [historyStore, userId]);

  const clearActionError = useCallback(() => {
    setState((current) => ({ ...current, actionError: null }));
  }, []);

  const runAction = useCallback(
    async <Result,>(
      actionName: AdminUserActionName,
      command: () => Promise<Result>,
      getUser: (result: Result) => AdminUserDetail | null,
    ) => {
      if (actionInFlightRef.current) {
        return null;
      }

      actionInFlightRef.current = true;
      const scope = scopeRef.current;
      readEpochRef.current += 1;
      setState((current) => ({
        ...current,
        actionError: null,
        actionLoading: actionName,
      }));

      try {
        const result = await command();
        if (scope !== scopeRef.current) return null;
        readEpochRef.current += 1;
        const user = getUser(result);
        historyStore.invalidate(userId, true);
        setState({
          actionError: null,
          actionLoading: null,
          error: null,
          status: user ? 'success' : 'not_found',
          user,
        });
        return result;
      } catch (error) {
        if (scope !== scopeRef.current) return null;
        reportError(normalizeApiError(error));
        if (
          isVersionConflict(error) ||
          (error instanceof Error && 'code' in error && error.code === 'USER_NOT_FOUND')
        ) {
          await loadUser('refreshing', true);
          if (scope !== scopeRef.current) return null;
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
    [historyStore, loadUser, reportError, userId],
  );

  useRealtimeInvalidation('user', () => loadUser('refreshing'), userId);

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

  const deleteUser = useCallback(async () => {
    const command = service.deleteUser;
    if (
      !command || !canUseAdminUsersCapability(service, 'deletion') ||
      !state.user?.version
    ) return null;
    if (
      deletionInputRef.current?.userId !== userId ||
      deletionInputRef.current.input.expectedVersion !== state.user.version
    ) {
      deletionInputRef.current = {
        userId,
        input: {
          expectedVersion: state.user.version,
          idempotencyKey: `delete-worker-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
        },
      };
    }
    const input = deletionInputRef.current.input;
    return runAction('delete', () => command.call(service, userId, input), () => null);
  }, [runAction, service, state.user?.version, userId]);

  return useMemo(
    () => ({
      ...state,
      activateUser,
      clearActionError,
      deactivateUser,
      deleteUser,
      refresh,
      resetPassword,
      updateUserRole,
    }),
    [
      activateUser,
      clearActionError,
      deactivateUser,
      deleteUser,
      refresh,
      resetPassword,
      state,
      updateUserRole,
    ],
  );
}
