import { useDeferredViewRefresh } from '@/state/ReadViewActivity';
import { useAppServices } from '@/state/AppServicesProvider';
import { useRealtimeInvalidation } from '@/state/useRealtimeInvalidation';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import type {
  AdminOverviewModel,
  AdminOverviewService,
} from './adminOverviewModel';

export type AdminOverviewState =
  | { error: null; model: AdminOverviewModel | null; status: 'idle' | 'loading' | 'refreshing' | 'success' }
  | { error: Error; model: AdminOverviewModel | null; status: 'error' };

export function useAdminOverview(service: AdminOverviewService, enabled = true, viewActive = true) {
  const { realtime } = useAppServices();
  const latestRequestRef = useRef(0);
  const [state, setState] = useState<AdminOverviewState>({
    error: null,
    model: null,
    status: 'loading',
  });

  const load = useCallback(
    async (mode: 'background' | 'loading' | 'refreshing') => {
      if (!enabled) return;
      const requestId = latestRequestRef.current + 1;
      latestRequestRef.current = requestId;
      setState((current) => ({
        error: null,
        model: current.model,
        status:
          mode === 'background'
            ? current.model
              ? 'success'
              : 'loading'
            : mode,
      }));
      try {
        const model = await service.getOverview();
        if (latestRequestRef.current === requestId) {
          setState({ error: null, model, status: 'success' });
        }
      } catch (error) {
        if (latestRequestRef.current === requestId) {
          setState((current) => ({
            error: error instanceof Error ? error : new Error('Unknown error'),
            model: current.model,
            status: 'error',
          }));
        }
      }
    },
    [enabled, service],
  );

  const invalidateOverview = useDeferredViewRefresh(() => load('background'), viewActive);

  useEffect(() => {
    void load('loading');
  }, [load]);

  useFocusEffect(
    useCallback(
      () => enabled ? service.subscribe?.(() => {
        void invalidateOverview();
      }) : undefined,
      [enabled, invalidateOverview, service],
    ),
  );

  useFocusEffect(
    useCallback(() => {
      const intervalMs = !enabled || realtime ? 0 : service.pollingIntervalMs;
      if (!intervalMs) {
        return undefined;
      }

      let cancelled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;

      const clearTimer = () => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      };
      const scheduleNext = () => {
        clearTimer();
        if (!cancelled && AppState.currentState === 'active') {
          timer = setTimeout(() => {
            void invalidateOverview().finally(scheduleNext);
          }, intervalMs);
        }
      };
      const handleAppStateChange = (nextState: AppStateStatus) => {
        clearTimer();
        if (nextState === 'active') {
          void invalidateOverview().finally(scheduleNext);
        }
      };

      const appStateSubscription = AppState.addEventListener(
        'change',
        handleAppStateChange,
      );
      scheduleNext();

      return () => {
        cancelled = true;
        clearTimer();
        appStateSubscription.remove();
      };
    }, [enabled, invalidateOverview, service.pollingIntervalMs, realtime]),
  );

  useRealtimeInvalidation('order,vehicle,user,shift,trip', invalidateOverview);

  const refresh = useCallback(() => load('refreshing'), [load]);
  const refreshInBackground = useCallback(() => load('background'), [load]);

  return useMemo(
    () => ({ ...state, refresh, refreshInBackground }),
    [refresh, refreshInBackground, state],
  );
}
