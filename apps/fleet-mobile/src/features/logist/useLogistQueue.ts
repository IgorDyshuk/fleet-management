import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  OrderListItem,
  OrdersService,
} from '@/services/orders/ordersModel';

type LogistQueueState =
  | {
      error: null;
      orders: OrderListItem[];
      status: 'idle' | 'loading' | 'refreshing' | 'success';
    }
  | { error: Error; orders: OrderListItem[]; status: 'error' };

export function useLogistQueue(service: OrdersService) {
  const [state, setState] = useState<LogistQueueState>({
    error: null,
    orders: [],
    status: 'idle',
  });

  const load = useCallback(
    async (status: 'loading' | 'refreshing') => {
      setState((current) => ({
        error: null,
        orders: current.orders,
        status,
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
    void load('loading');
  }, [load]);

  const refresh = useCallback(() => load('refreshing'), [load]);

  return useMemo(() => ({ ...state, refresh }), [refresh, state]);
}
