import {
  createContext,
  type ReactNode,
  useEffect,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { AppState } from 'react-native';

import type {
  AssignVehicleInput,
  PendingUrgentAssignmentInput,
  OrderCommandInput,
  CreateOrderInput,
  OrdersService,
  ReassignVehicleInput,
  UpdateOrderInput,
} from '@/services/orders/ordersModel';

import { OrdersStore } from './OrdersStore';
import { useAuth } from './AuthProvider';

const OrdersStoreContext = createContext<OrdersStore | null>(null);

export function OrdersProvider({
  children,
  service,
}: {
  children: ReactNode;
  service: OrdersService;
}) {
  const [store] = useState(() => new OrdersStore(service));
  const { currentUser } = useAuth();

  useEffect(() => {
    const subscribable = service as OrdersService & {
      subscribe?: (
        listener: (
          order: import('@/services/orders/ordersModel').OrderDetail,
          type: 'order.created' | 'order.updated' | 'order.status_changed',
        ) => void,
      ) => () => void;
    };
    return subscribable.subscribe?.((order, type) => {
      store.receiveRealtimeEvent({ order, type });
    }) ?? undefined;
  }, [service, store]);

  useEffect(() => {
    if (!currentUser) return undefined;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void store.refresh('silent');
      }
    });
    return () => subscription.remove();
  }, [currentUser, store]);

  useEffect(() => {
    const pollable = service as OrdersService & { pollingIntervalMs?: number };
    if (!currentUser || !pollable.pollingIntervalMs) {
      return undefined;
    }
    const timer = setInterval(() => {
      void store.refresh('silent');
    }, pollable.pollingIntervalMs);
    return () => clearInterval(timer);
  }, [currentUser, service, store]);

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
      reassignVehicle: (orderId: string, input: ReassignVehicleInput) =>
        store.reassignVehicle(orderId, input),
      cancelPendingUrgentAssignment: (orderId: string, input: PendingUrgentAssignmentInput) =>
        store.cancelPendingUrgentAssignment(orderId, input),
      confirmAssignmentReview: (orderId: string, input: OrderCommandInput) =>
        store.confirmAssignmentReview(orderId, input),
      createOrder: (input: CreateOrderInput) => store.createOrder(input),
      ensureLoaded: () => store.ensureLoaded(),
      getOrder: (orderId: string) => store.getOrder(orderId),
      listVehicleCandidates: (orderId: string, durationMinutes?: number) =>
        store.listVehicleCandidates(orderId, durationMinutes),
      receiveRealtimeEvent: store.receiveRealtimeEvent.bind(store),
      refresh: () => store.refresh('refreshing'),
      reloadSilently: () => store.refresh('silent'),
      reportInProgressProblem: (orderId: string, input: OrderCommandInput) =>
        store.reportInProgressProblem(orderId, input),
      timeoutPendingUrgentAssignment: (orderId: string, input: PendingUrgentAssignmentInput) =>
        store.timeoutPendingUrgentAssignment(orderId, input),
      updateOrder: (orderId: string, input: UpdateOrderInput) =>
        store.updateOrder(orderId, input),
    }),
    [store],
  );

  return useMemo(() => ({ ...snapshot, ...actions }), [actions, snapshot]);
}
