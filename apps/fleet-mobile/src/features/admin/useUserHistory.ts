import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { ApiError } from '@project-fleet/api-client';

import { normalizeApiError } from '@/services/api/normalizeApiError';
import { useAppError } from '@/state/AppErrorProvider';
import { useAppServices } from '@/state/AppServicesProvider';
import { useUserHistoryStore } from '@/state/UserHistoryProvider';
import type { AdminUsersService } from './adminUsersModel';

export function useUserHistory(userId: string, service: AdminUsersService) {
  const store = useUserHistoryStore(service);
  const { realtime } = useAppServices();
  const { reportError } = useAppError();
  const entry = useSyncExternalStore(store.subscribe, () => store.getEntry(userId));
  const [refreshing, setRefreshing] = useState(false);
  const activeRef = useRef(false);

  useFocusEffect(useCallback(() => {
    const foreground = () => AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
    const synchronize = () => {
      activeRef.current = foreground();
      if (activeRef.current) void store.ensureLoaded(userId);
    };
    if (realtime?.getStatus() !== 'connected') store.invalidate(userId);
    synchronize();
    const unsubscribe = store.subscribe(() => {
      const current = store.getEntry(userId);
      if (activeRef.current && foreground() && current.stale && !current.loading && !current.error) void store.ensureLoaded(userId);
    });
    const subscription = AppState.addEventListener('change', synchronize);
    return () => { activeRef.current = false; unsubscribe(); subscription.remove(); };
  }, [realtime, store, userId]));

  useEffect(() => {
    if (entry.error) reportError(normalizeApiError(entry.error));
  }, [entry.error, reportError]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try { await store.refresh(userId); }
    finally { setRefreshing(false); }
  }, [store, userId]);
  const error = entry.error;
  const notFound = error instanceof ApiError
    ? error.kind === 'not_found' || error.code === 'USER_NOT_FOUND'
    : (error as { code?: string } | null)?.code === 'USER_NOT_FOUND';
  const status = error ? (notFound ? 'not_found' : 'error')
    : !entry.data ? (!entry.stale && !entry.loading ? 'not_found' : 'loading')
      : refreshing ? 'refreshing' : 'success';
  return { activity: entry.data?.activity ?? [], role: entry.data?.role, refresh, status };
}
