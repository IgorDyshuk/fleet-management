import {
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';

import type {
  AssignVehicleInput,
  PendingUrgentAssignmentInput,
  CreateOrderInput,
  OrdersService,
  UpdateOrderInput,
} from '@/services/orders/ordersModel';

import { OrdersStore } from './OrdersStore';

const OrdersStoreContext = createContext<OrdersStore | null>(null);

export function OrdersProvider({
  children,
  service,
}: {
  children: ReactNode;
  service: OrdersService;
}) {
  const [store] = useState(() => new OrdersStore(service));

  return (
    <OrdersStoreContext.Provider value={store}>
      {children}
    </OrdersStoreContext.Provider>
  );
}

export function useOrdersStore() {
  const store = useContext(OrdersStoreContext);
  if (!store) {
    throw new Error('OrdersProvider is required.');
  }
  return store;
}

export function useOrders() {
  const store = useOrdersStore();
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );

  const actions = useMemo(
    () => ({
      assignVehicle: (orderId: string, input: AssignVehicleInput) =>
        store.assignVehicle(orderId, input),
      cancelPendingUrgentAssignment: (orderId: string, input: PendingUrgentAssignmentInput) =>
        store.cancelPendingUrgentAssignment(orderId, input),
      createOrder: (input: CreateOrderInput) => store.createOrder(input),
      ensureLoaded: () => store.ensureLoaded(),
      getOrder: (orderId: string) => store.getOrder(orderId),
      receiveRealtimeEvent: store.receiveRealtimeEvent.bind(store),
      refresh: () => store.refresh('refreshing'),
      reloadSilently: () => store.refresh('silent'),
      timeoutPendingUrgentAssignment: (orderId: string, input: PendingUrgentAssignmentInput) =>
        store.timeoutPendingUrgentAssignment(orderId, input),
      updateOrder: (orderId: string, input: UpdateOrderInput) =>
        store.updateOrder(orderId, input),
    }),
    [store],
  );

  return useMemo(() => ({ ...snapshot, ...actions }), [actions, snapshot]);
}
