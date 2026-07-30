import { useCallback, useEffect, useMemo, useState } from 'react';

import type { OrdersService, OrderListItem } from '@/services/orders/ordersModel';

export type DispatcherOrdersState =
  | { error: null; status: 'idle' | 'loading' | 'refreshing' | 'success'; orders: OrderListItem[] }
  | { error: Error; status: 'error'; orders: OrderListItem[] };

export type UseDispatcherOrdersResult = DispatcherOrdersState & {
  refresh(): Promise<void>;
  reloadSilently(): Promise<void>;
};

export function useDispatcherOrders(service: OrdersService): UseDispatcherOrdersResult {
  const [state, setState] = useState<DispatcherOrdersState>({
    error: null,
    orders: [],
    status: 'idle',
  });

  const loadOrders = useCallback(
    async (mode: 'loading' | 'refreshing') => {
      setState((current) => ({
        error: null,
        orders: current.orders,
        status: mode,
      }));

      try {
        const orders = await service.listOrders();
        setState({ error: null, orders, status: 'success' });
      } catch (error) {
        setState((current) => ({
          error: error instanceof Error ? error : new Error('Unknown error'),
          orders: current.orders,
          status: 'error',
        }));
      }
    },
    [service],
  );

  useEffect(() => {
    let cancelled = false;

    const loadInitialOrders = async () => {
      setState((current) => ({
        error: null,
        orders: current.orders,
        status: 'loading',
      }));

      try {
        const orders = await service.listOrders();
        if (!cancelled) {
          setState({ error: null, orders, status: 'success' });
        }
      } catch (error) {
        if (!cancelled) {
          setState((current) => ({
            error: error instanceof Error ? error : new Error('Unknown error'),
            orders: current.orders,
            status: 'error',
          }));
        }
      }
    };

    void loadInitialOrders();
    return () => {
      cancelled = true;
    };
  }, [service]);

  const refresh = useCallback(() => loadOrders('refreshing'), [loadOrders]);
  const reloadSilently = useCallback(async () => {
    try {
      const orders = await service.listOrders();
      setState({ error: null, orders, status: 'success' });
    } catch (error) {
      setState((current) =>
        current.status === 'success'
          ? current
          : {
              error: error instanceof Error ? error : new Error('Unknown error'),
              orders: current.orders,
              status: 'error',
            },
      );
    }
  }, [service]);

  return useMemo(
    () => ({ ...state, refresh, reloadSilently }),
    [refresh, reloadSilently, state],
  );
}
