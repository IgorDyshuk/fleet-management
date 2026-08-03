import { useEffect, useMemo } from 'react';

import type {
  OrderListItem,
  OrdersService,
} from '@/services/orders/ordersModel';
import { useOrders } from '@/state/OrdersProvider';

type LogistQueueState =
  | {
      error: null;
      orders: OrderListItem[];
      status: 'idle' | 'loading' | 'refreshing' | 'success';
    }
  | { error: Error; orders: OrderListItem[]; status: 'error' };

export function useLogistQueue(service: OrdersService) {
  const {
    ensureLoaded,
    error,
    orderIds,
    ordersById,
    refresh,
    status,
  } = useOrders();

  useEffect(() => {
    void ensureLoaded();
  }, [ensureLoaded]);

  return useMemo(() => {
    const currentOrders = orderIds.map((id) => ordersById[id]);
    const state: LogistQueueState = status === 'error'
      ? { error: error ?? new Error('Unknown error'), orders: currentOrders, status: 'error' }
      : { error: null, orders: currentOrders, status };
    return { ...state, refresh };
  }, [error, orderIds, ordersById, refresh, status]);
}
