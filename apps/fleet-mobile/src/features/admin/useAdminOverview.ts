import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  AdminOverviewModel,
  AdminOverviewService,
} from './adminOverviewModel';

export type AdminOverviewState =
  | { error: null; model: AdminOverviewModel | null; status: 'idle' | 'loading' | 'refreshing' | 'success' }
  | { error: Error; model: AdminOverviewModel | null; status: 'error' };

export function useAdminOverview(service: AdminOverviewService) {
  const [state, setState] = useState<AdminOverviewState>({
    error: null,
    model: null,
    status: 'loading',
  });

  const load = useCallback(
    async (mode: 'background' | 'loading' | 'refreshing') => {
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
        setState({ error: null, model, status: 'success' });
      } catch (error) {
        setState((current) => ({
          error: error instanceof Error ? error : new Error('Unknown error'),
          model: current.model,
          status: 'error',
        }));
      }
    },
    [service],
  );

  useEffect(() => {
    let cancelled = false;
    void service
      .getOverview()
      .then((model) => {
        if (!cancelled) {
          setState({ error: null, model, status: 'success' });
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setState({
            error: error instanceof Error ? error : new Error('Unknown error'),
            model: null,
            status: 'error',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [service]);

  useEffect(() => {
    const subscribable = service as AdminOverviewService & {
      subscribe?: (listener: () => void) => () => void;
    };
    return subscribable.subscribe?.(() => {
      void load('background');
    }) ?? undefined;
  }, [load, service]);

  const refresh = useCallback(() => load('refreshing'), [load]);
  const refreshInBackground = useCallback(() => load('background'), [load]);

  return useMemo(
    () => ({ ...state, refresh, refreshInBackground }),
    [refresh, refreshInBackground, state],
  );
}
