import { useCallback, useEffect, useMemo, useState } from 'react';

import type { AdminUserListItem, AdminUsersService } from './adminUsersModel';
import { mockAdminUsersService } from './adminUsersModel';

export type AdminUsersState =
  | { error: null; status: 'idle'; users: AdminUserListItem[] }
  | { error: null; status: 'loading'; users: AdminUserListItem[] }
  | { error: null; status: 'refreshing'; users: AdminUserListItem[] }
  | { error: Error; status: 'error'; users: AdminUserListItem[] }
  | { error: null; status: 'success'; users: AdminUserListItem[] };

export type UseAdminUsersResult = AdminUsersState & {
  refresh(): Promise<void>;
};

export function useAdminUsers(
  service: AdminUsersService = mockAdminUsersService,
  reloadKey = 0,
): UseAdminUsersResult {
  const [state, setState] = useState<AdminUsersState>({
    error: null,
    status: 'idle',
    users: [],
  });

  const loadUsers = useCallback(
    async (mode: 'loading' | 'refreshing') => {
      setState((current) => ({
        error: null,
        status: mode,
        users: current.users,
      }));

      try {
        const users = await service.listUsers();
        setState({ error: null, status: 'success', users });
      } catch (error) {
        setState((current) => ({
          error: error instanceof Error ? error : new Error('Unknown error'),
          status: 'error',
          users: current.users,
        }));
      }
    },
    [service],
  );

  useEffect(() => {
    let isCancelled = false;

    const loadInitialUsers = async () => {
      setState((current) => ({
        error: null,
        status: 'loading',
        users: current.users,
      }));

      try {
        const users = await service.listUsers();
        if (!isCancelled) {
          setState({ error: null, status: 'success', users });
        }
      } catch (error) {
        if (!isCancelled) {
          setState((current) => ({
            error: error instanceof Error ? error : new Error('Unknown error'),
            status: 'error',
            users: current.users,
          }));
        }
      }
    };

    void loadInitialUsers();

    return () => {
      isCancelled = true;
    };
  }, [reloadKey, service]);

  const refresh = useCallback(() => loadUsers('refreshing'), [loadUsers]);

  return useMemo(
    () => ({
      ...state,
      refresh,
    }),
    [refresh, state],
  );
}
