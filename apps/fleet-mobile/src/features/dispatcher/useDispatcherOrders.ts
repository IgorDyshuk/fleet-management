import { useEffect, useMemo } from 'react';

import type { OrdersService, OrderListItem } from '@/services/orders/ordersModel';
import { useOrders } from '@/state/OrdersProvider';

export type DispatcherOrdersState =
  | { error: null; status: 'idle' | 'loading' | 'refreshing' | 'success'; orders: OrderListItem[] }
  | { error: Error; status: 'error'; orders: OrderListItem[] };

export type UseDispatcherOrdersResult = DispatcherOrdersState & {
  refresh(): Promise<void>;
  reloadSilently(): Promise<void>;
};

export function useDispatcherOrders(service: OrdersService): UseDispatcherOrdersResult {
  const {
    ensureLoaded,
    error,
    orderIds,
    ordersById,
    refresh,
    reloadSilently,
    status,
  } = useOrders();

  useEffect(() => {
    void ensureLoaded();
  }, [ensureLoaded]);

  return useMemo(() => {
    const currentOrders = orderIds.map((id) => ordersById[id]);
    const state: DispatcherOrdersState = status === 'error'
      ? { error: error ?? new Error('Unknown error'), orders: currentOrders, status: 'error' }
      : { error: null, orders: currentOrders, status };
    return { ...state, refresh, reloadSilently };
  }, [error, orderIds, ordersById, refresh, reloadSilently, status]);
}
