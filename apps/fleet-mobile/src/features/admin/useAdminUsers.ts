import { useRealtimeInvalidation } from '@/state/useRealtimeInvalidation';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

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
  searchDelayMs = 0,
): UseAdminUsersResult {
  const [state, setState] = useState<AdminUsersState>({
    error: null,
    status: 'idle',
    users: [],
  });

  const requestEpochRef = useRef(0);
  const requestScopeRef = useRef({ active: true });
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previousInputRef = useRef({ query, reloadKey, service, usersLoader });

  // Invalidate old results before passive effects or a delayed search can run.
  useLayoutEffect(() => {
    const scope = { active: true };
    requestScopeRef.current = scope;
    requestEpochRef.current++;
    return () => { scope.active = false; };
  }, [query, reloadKey, service, usersLoader]);

  const loadUsers = useCallback(
    async (mode: 'loading' | 'refreshing') => {
      if (searchTimerRef.current !== null) {
        clearTimeout(searchTimerRef.current);
        searchTimerRef.current = null;
      }
      const scope = requestScopeRef.current;
      const epoch = ++requestEpochRef.current;
      setState((current) => ({ error: null, status: mode, users: current.users }));
      try {
        const users = await (usersLoader ? usersLoader() : service.listUsers(query));
        if (scope.active && epoch === requestEpochRef.current) {
          setState({ error: null, status: 'success', users });
        }
      } catch (error) {
        if (scope.active && epoch === requestEpochRef.current) {
          setState((current) => ({
            error: error instanceof Error ? error : new Error('Unknown error'),
            status: 'error',
            users: current.users,
          }));
        }
      }
    },
    [query, service, usersLoader],
  );

  useRealtimeInvalidation('user', () => loadUsers('refreshing'));

  useEffect(() => {
    const previous = previousInputRef.current;
    previousInputRef.current = { query, reloadKey, service, usersLoader };
    const onlySearchChanged = previous.query.query !== query.query
      && previous.query.role === query.role
      && previous.query.status === query.status
      && previous.reloadKey === reloadKey
      && previous.service === service
      && previous.usersLoader === usersLoader;
    if (searchDelayMs > 0 && onlySearchChanged && query.query.trim()) {
      setState((current) => ({ error: null, status: 'loading', users: current.users }));
      searchTimerRef.current = setTimeout(() => {
        searchTimerRef.current = null;
        void loadUsers('loading');
      }, searchDelayMs);
    } else {
      void loadUsers('loading');
    }
    return () => {
      if (searchTimerRef.current !== null) clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    };
  }, [loadUsers, query, reloadKey, searchDelayMs, service, usersLoader]);

  const refresh = useCallback(() => loadUsers('refreshing'), [loadUsers]);

  return useMemo(
    () => ({
      ...state,
      refresh,
    }),
    [refresh, state],
  );
}
