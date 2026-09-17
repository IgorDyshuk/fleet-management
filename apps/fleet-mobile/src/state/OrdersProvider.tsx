import {
  createContext,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useContext,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { usePathname } from 'expo-router';
import { AppState } from 'react-native';

import type {
  AssignVehicleInput,
  PendingUrgentAssignmentInput,
  OrderCommandInput,
  CreateOrderInput,
  OrderListItem,
  OrdersService,
  ReassignVehicleInput,
  UpdateOrderInput,
} from '@/services/orders/ordersModel';

import {
  getLogistInAppNotifications,
  getLogistPickupSoonNotification,
} from '@/features/logist/logistInAppNotifications';
import { getDispatcherInAppNotifications } from '@/features/dispatcher/dispatcherInAppNotifications';
import { OrdersStore } from './OrdersStore';
import { useAuth } from './AuthProvider';
import { useAppServices } from './AppServicesProvider';
import { useInAppNotifications } from './InAppNotificationsProvider';

const OrdersStoreContext = createContext<OrdersStore | null>(null);
const DISPATCHER_FOREGROUND_POLLING_INTERVAL_MS = 2_000;
const LOGIST_FOREGROUND_POLLING_INTERVAL_MS = 2_000;
const LOGIST_CANONICAL_DETAIL_REFRESH_INTERVAL_MS = 2_000;
const IN_APP_NOTIFICATION_BATCH_MS = 350;

type OrdersProjection = Readonly<Record<string, OrderListItem>>;

const isPendingUrgentOrder = (order: OrderListItem) =>
  order.priority === 'urgent'
  && order.status === 'assigned'
  && order.assignment?.status === 'pending_driver'
  && Boolean(order.assignment.confirmationExpiresAt);

const isOpenOrder = (order: OrderListItem) =>
  order.status !== 'completed' && order.status !== 'cancelled';

// The list endpoint is intentionally lightweight and may omit an operational
// reason such as `order_changed`. A visible list-field change still tells us to
// fetch the canonical detail immediately, including after a card leaves work
// for the queue.
const hasLogistListProjectionChanged = (
  previous: OrderListItem,
  next: OrderListItem,
) => previous.version !== next.version
  || previous.updatedAt !== next.updatedAt
  || previous.status !== next.status
  || previous.priority !== next.priority
  || previous.scheduledAt !== next.scheduledAt
  || previous.pickupAddress !== next.pickupAddress
  || previous.destinationAddress !== next.destinationAddress
  || previous.operationType !== next.operationType
  || previous.serviceClass !== next.serviceClass
  || previous.assignment?.id !== next.assignment?.id
  || previous.assignment?.status !== next.assignment?.status
  || previous.assignedVehicle?.id !== next.assignedVehicle?.id;

export function OrdersProvider({
  children,
  service,
}: {
  children: ReactNode;
  service: OrdersService;
}) {
  const { currentUser } = useAuth();
  // A logout mounts the anonymous scope, so signing back into the same account
  // also creates a fresh store and fresh synchronization refs before rendering.
  const scopeKey = JSON.stringify([currentUser?.id ?? null, currentUser?.role ?? null]);
  return (
    <SessionOrdersProvider key={scopeKey} service={service}>
      {children}
    </SessionOrdersProvider>
  );
}

function SessionOrdersProvider({
  children,
  service,
}: {
  children: ReactNode;
  service: OrdersService;
}) {
  const [store] = useState(() => new OrdersStore(service));
  const { currentUser } = useAuth();
  const isAuthenticated = currentUser !== null;
  useLayoutEffect(() => {
    if (isAuthenticated) store.activate();
    else store.deactivate();
    return () => store.deactivate();
  }, [store, isAuthenticated]);
  const { config } = useAppServices();
  const { publishNotification } = useInAppNotifications();
  const pathname = usePathname();
  const waitingOrderId = useMemo(() => {
    const match = pathname.match(/^\/logist\/orders\/([^/]+)\/waiting$/);
    return match ? decodeURIComponent(match[1]) : null;
  }, [pathname]);
  const previousOrdersRef = useRef<
    OrdersProjection | null
  >(null);
  const notificationBaselineRef = useRef<OrdersProjection | null>(null);
  const notificationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const canonicalDetailRefreshesRef = useRef(new Set<string>());
  const timeoutKeysRef = useRef(new Set<string>());
  const logistPickupSoonStateRef = useRef(new Map<string, boolean>());
  const lastCanonicalDetailRefreshAtRef = useRef(0);
  // React Native can report `unknown` while the native bridge is starting.
  // Keep foreground synchronization alive until the app explicitly becomes
  // inactive or backgrounded; otherwise it would only resume after a manual
  // refresh or a later lifecycle transition.
  const [appState, setAppState] = useState(() => AppState.currentState ?? 'active');
  const isAppForeground = appState !== 'background' && appState !== 'inactive';

  useEffect(() => {
    if (currentUser?.role !== 'logist') return;
    void store.ensureLoaded();
  }, [currentUser?.id, currentUser?.role, store]);

  useEffect(() => {
    const currentSnapshot = store.getSnapshot();
    previousOrdersRef.current = currentSnapshot.status === 'success'
      ? currentSnapshot.ordersById
      : null;

    const flushNotifications = () => {
      notificationTimerRef.current = null;
      const notificationBaseline = notificationBaselineRef.current;
      notificationBaselineRef.current = null;
      const latestSnapshot = store.getSnapshot();
      if (
        !notificationBaseline
        || latestSnapshot.status !== 'success'
        || store.isLocalMutationInFlight
      ) {
        return;
      }

      // A single breakdown mutates several orders. HTTP canonical detail reads
      // may arrive one by one, so batch their foreground comparison briefly and
      // allow the role models to emit one vehicle incident instead of one banner
      // per released order.
      if (currentUser?.role === 'logist') {
        for (const notification of getLogistInAppNotifications(
          notificationBaseline,
          latestSnapshot.ordersById,
          new Date(),
          { suppressUrgentResponseForOrderId: waitingOrderId },
        )) {
          publishNotification(notification);
        }
      }

      if (currentUser?.role === 'dispatcher') {
        for (const notification of getDispatcherInAppNotifications(
          notificationBaseline,
          latestSnapshot.ordersById,
        )) {
          publishNotification(notification);
        }
      }
    };

    const unsubscribe = store.subscribe(() => {
      const nextSnapshot = store.getSnapshot();
      if (nextSnapshot.status !== 'success') return;

      const previousOrders = previousOrdersRef.current;
      if (previousOrders && !store.isLocalMutationInFlight) {
        if (!notificationBaselineRef.current) {
          notificationBaselineRef.current = previousOrders;
        }
        if (notificationTimerRef.current) {
          clearTimeout(notificationTimerRef.current);
        }
        notificationTimerRef.current = setTimeout(flushNotifications, IN_APP_NOTIFICATION_BATCH_MS);

        // A compact GET /orders row can omit management fields such as the
        // current assignment or `order_changed`. When a logist or dispatcher
        // observes any external list transition, read the canonical detail in
        // this global provider. The dispatcher card therefore updates after a
        // logist reassigns or confirms the edited order, without a manual pull
        // to refresh or opening its detail screen.
        if (currentUser?.role === 'logist' || currentUser?.role === 'dispatcher') {
          for (const order of Object.values(nextSnapshot.ordersById)) {
            const previousOrder = previousOrders[order.id];
            if (
              !previousOrder
              || !isOpenOrder(order)
              || !hasLogistListProjectionChanged(previousOrder, order)
              || canonicalDetailRefreshesRef.current.has(order.id)
            ) {
              continue;
            }
            canonicalDetailRefreshesRef.current.add(order.id);
            void store.getOrder(order.id)
              .catch(() => undefined)
              .finally(() => {
                canonicalDetailRefreshesRef.current.delete(order.id);
              });
          }
        }
      }
      previousOrdersRef.current = nextSnapshot.ordersById;
    });
    return () => {
      unsubscribe();
      if (notificationTimerRef.current) {
        clearTimeout(notificationTimerRef.current);
        notificationTimerRef.current = null;
      }
      notificationBaselineRef.current = null;
    };
  }, [currentUser?.id, currentUser?.role, publishNotification, store, waitingOrderId]);

  useEffect(() => {
    if (!currentUser) return undefined;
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
  }, [currentUser, service, store]);

  useEffect(() => {
    if (!currentUser) return undefined;
    const subscription = AppState.addEventListener('change', (state) => {
      setAppState(state);
      if (state === 'active') {
        void store.refresh('silent');
      }
    });
    return () => subscription.remove();
  }, [currentUser, store]);

  useEffect(() => {
    const pollable = service as OrdersService & { pollingIntervalMs?: number };
    if (!currentUser || !isAppForeground) {
      return undefined;
    }

    if (currentUser.role === 'logist' || currentUser.role === 'dispatcher') {
      let cancelled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const intervalMs = currentUser.role === 'logist'
        ? LOGIST_FOREGROUND_POLLING_INTERVAL_MS
        : DISPATCHER_FOREGROUND_POLLING_INTERVAL_MS;

      const pollActiveWorkspaceOrders = async () => {
        // Await the current request before scheduling the next one. This keeps
        // the short foreground fallback alive after a transient failure without
        // stacking or perpetually coalescing silent requests.
        await store.refresh('silent').catch(() => undefined);
        if (!cancelled) {
          timer = setTimeout(pollActiveWorkspaceOrders, intervalMs);
        }
      };

      void pollActiveWorkspaceOrders();
      return () => {
        cancelled = true;
        if (timer) clearTimeout(timer);
      };
    }

    if (!pollable.pollingIntervalMs) {
      return undefined;
    }
    const timer = setInterval(() => {
      void store.refresh('silent');
    }, pollable.pollingIntervalMs);
    return () => clearInterval(timer);
  }, [currentUser, isAppForeground, service, store]);

  useEffect(() => {
    if (
      (currentUser?.role !== 'logist' && currentUser?.role !== 'dispatcher')
      || !isAppForeground
    ) {
      return undefined;
    }

    const synchronizeManagementOrders = () => {
      const snapshot = store.getSnapshot();
      if (snapshot.status !== 'success') return;

      const now = Date.now();
      const openOrders = snapshot.orderIds
        .map((id) => snapshot.ordersById[id])
        .filter(isOpenOrder);
      const pendingOrders = openOrders.filter(isPendingUrgentOrder);

      if (
        config.apiMode === 'http'
        && now - lastCanonicalDetailRefreshAtRef.current
          >= LOGIST_CANONICAL_DETAIL_REFRESH_INTERVAL_MS
      ) {
        lastCanonicalDetailRefreshAtRef.current = now;
        // Keep reading logist details throughout execution: both attention
        // reasons and driver stages can lag in the compact list. The
        // dispatcher backend currently keeps its list projection stale until a
        // detail request, so it re-reads every open order. Per-order guards
        // ensure slow requests never accumulate across foreground cycles.
        const canonicalOrders = currentUser.role === 'dispatcher'
          ? openOrders
          : openOrders.filter((item) => item.status === 'assigned' || item.status === 'in_progress');
        for (const order of canonicalOrders) {
          if (canonicalDetailRefreshesRef.current.has(order.id)) continue;

          canonicalDetailRefreshesRef.current.add(order.id);
          void store.getOrder(order.id)
            .catch(() => undefined)
            .finally(() => {
              canonicalDetailRefreshesRef.current.delete(order.id);
            });
        }
      }

      if (currentUser.role !== 'logist') return;

      // Polling refreshes the order projection, but an order does not change
      // exactly when the clock crosses "two hours before pickup". Observe
      // that boundary separately so an unassigned order gets its critical
      // foreground banner even without a new backend write or page change.
      const pickupSoonStates = logistPickupSoonStateRef.current;
      const visibleOrderIds = new Set<string>();
      for (const order of openOrders) {
        visibleOrderIds.add(order.id);
        const notification = getLogistPickupSoonNotification(order, new Date(now));
        const wasPickupSoon = pickupSoonStates.get(order.id);
        pickupSoonStates.set(order.id, Boolean(notification));
        if (wasPickupSoon === false && notification && !store.isLocalMutationInFlight) {
          publishNotification(notification);
        }
      }
      for (const orderId of pickupSoonStates.keys()) {
        if (!visibleOrderIds.has(orderId)) pickupSoonStates.delete(orderId);
      }

      for (const order of pendingOrders) {
        const deadline = order.assignment?.confirmationExpiresAt;
        const key = `timeout-urgent-${order.id}-${order.version ?? 1}`;
        if (
          !deadline
          || Date.parse(deadline) > now
          || timeoutKeysRef.current.has(key)
        ) {
          continue;
        }

        timeoutKeysRef.current.add(key);
        // This is a system recovery for an expired deadline, not a command made
        // by the logist. Keep it outside runLocalMutation so the ordinary
        // external-event notification is emitted on every non-waiting screen.
        void store.timeoutPendingUrgentAssignment(order.id, {
          expectedVersion: order.version ?? 1,
          idempotencyKey: key,
        }).then(
          () => store.refresh('silent'),
          () => {
            // In mock mode retrying is useful for the local demo. In HTTP mode
            // retain the key: a server rejection must not become a request loop.
            if (config.apiMode !== 'http') timeoutKeysRef.current.delete(key);
            return store.refresh('silent');
          },
        );
      }
    };

    synchronizeManagementOrders();
    const timer = setInterval(synchronizeManagementOrders, 1_000);
    return () => clearInterval(timer);
  }, [
    config.apiMode,
    currentUser?.id,
    currentUser?.role,
    isAppForeground,
    publishNotification,
    store,
  ]);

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
      assignVehicle: (orderId: string, input: AssignVehicleInput) => store.runLocalMutation(
        () => store.assignVehicle(orderId, input),
      ),
      canCancelOrder: store.canCancelOrder,
      cancelOrder: (orderId: string, input: OrderCommandInput) => store.runLocalMutation(
        () => store.cancelOrder(orderId, input),
      ),
      reassignVehicle: (orderId: string, input: ReassignVehicleInput) => store.runLocalMutation(
        () => store.reassignVehicle(orderId, input),
      ),
      cancelPendingUrgentAssignment: (orderId: string, input: PendingUrgentAssignmentInput) => store.runLocalMutation(
        () => store.cancelPendingUrgentAssignment(orderId, input),
      ),
      confirmAssignmentReview: (orderId: string, input: OrderCommandInput) => store.runLocalMutation(
        () => store.confirmAssignmentReview(orderId, input),
      ),
      createOrder: (input: CreateOrderInput) => store.runLocalMutation(() => store.createOrder(input)),
      ensureLoaded: () => store.ensureLoaded(),
      getOrder: (orderId: string) => store.getOrder(orderId),
      listVehicleCandidates: (orderId: string, durationMinutes?: number) =>
        store.listVehicleCandidates(orderId, durationMinutes),
      receiveRealtimeEvent: store.receiveRealtimeEvent.bind(store),
      refresh: () => store.refresh('refreshing'),
      reloadSilently: () => store.refresh('silent'),
      reportInProgressProblem: (orderId: string, input: OrderCommandInput) => store.runLocalMutation(
        () => store.reportInProgressProblem(orderId, input),
      ),
      timeoutPendingUrgentAssignment: (orderId: string, input: PendingUrgentAssignmentInput) => store.runLocalMutation(
        () => store.timeoutPendingUrgentAssignment(orderId, input),
      ),
      updateOrder: (orderId: string, input: UpdateOrderInput) => store.runLocalMutation(
        () => store.updateOrder(orderId, input),
      ),
    }),
    [store],
  );

  return useMemo(() => ({ ...snapshot, ...actions }), [actions, snapshot]);
}
