import { useRealtimeInvalidation } from '@/state/useRealtimeInvalidation';
import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  AdminUserListItem,
  AdminUsersReadQuery,
  AdminUsersService,
} from './adminUsersModel';

export type AdminUsersState =
  | { error: null; status: 'idle'; users: AdminUserListItem[] }
  | { error: null; status: 'loading'; users: AdminUserListItem[] }
  | { error: null; status: 'refreshing'; users: AdminUserListItem[] }
  | { error: Error; status: 'error'; users: AdminUserListItem[] }
  | { error: null; status: 'success'; users: AdminUserListItem[] };

export type UseAdminUsersResult = AdminUsersState & {
  refresh(): Promise<void>;
};

type UsersLoader = () => Promise<AdminUserListItem[]>;

export function useAdminUsers(
  service: AdminUsersService,
  query: AdminUsersReadQuery,
  reloadKey = 0,
  usersLoader?: UsersLoader,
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
        const users = await (usersLoader
          ? usersLoader()
          : service.listUsers(query));
        setState({ error: null, status: 'success', users });
      } catch (error) {
        setState((current) => ({
          error: error instanceof Error ? error : new Error('Unknown error'),
          status: 'error',
          users: current.users,
        }));
      }
    },
    [query, service, usersLoader],
  );

  useRealtimeInvalidation('user', () => loadUsers('refreshing'));

  useEffect(() => {
    let isCancelled = false;

    const loadInitialUsers = async () => {
      setState((current) => ({
        error: null,
        status: 'loading',
        users: current.users,
      }));

      try {
        const users = await (usersLoader
          ? usersLoader()
          : service.listUsers(query));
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
  }, [query, reloadKey, service, usersLoader]);

  const refresh = useCallback(() => loadUsers('refreshing'), [loadUsers]);

  return useMemo(
    () => ({
      ...state,
      refresh,
    }),
    [refresh, state],
  );
}
