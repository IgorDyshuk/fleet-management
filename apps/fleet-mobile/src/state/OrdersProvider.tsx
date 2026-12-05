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
  TerminalOrderStatus,
  UpdateOrderInput,
} from '@/services/orders/ordersModel';

import {
  getLogistInAppNotifications,
  getLogistPickupSoonNotification,
} from '@/features/logist/logistInAppNotifications';
import { getDispatcherInAppNotifications } from '@/features/dispatcher/dispatcherInAppNotifications';
import {
  getOrderPollingDelay,
  OrderDetailRefreshQueue,
} from './OrderDetailRefreshQueue';
import { OrdersStore } from './OrdersStore';
import { OrderArchiveStore } from './OrderArchiveStore';
import { useAuth } from './AuthProvider';
import { useAppServices } from './AppServicesProvider';
import { useInAppNotifications } from './InAppNotificationsProvider';

const OrdersStoreContext = createContext<OrdersStore | null>(null);
const OrderArchiveStoreContext = createContext<OrderArchiveStore | null>(null);
const DISPATCHER_FOREGROUND_POLLING_INTERVAL_MS = 2_000;
const LOGIST_FOREGROUND_POLLING_INTERVAL_MS = 2_000;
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
const hasOrderListProjectionChanged = (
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
  const [archiveStore] = useState(() => new OrderArchiveStore(service));
  const { currentUser } = useAuth();
  const isAuthenticated = currentUser !== null;
  useLayoutEffect(() => {
    if (isAuthenticated) {
      store.activate();
      archiveStore.activate();
    } else {
      store.deactivate();
      archiveStore.deactivate();
    }
    return () => {
      store.deactivate();
      archiveStore.deactivate();
    };
  }, [archiveStore, store, isAuthenticated]);
  const { config, realtime } = useAppServices();
  const { presentationLifecycle, publishNotification } = useInAppNotifications();
  const pathname = usePathname();
  const waitingOrderId = useMemo(() => {
    const match = pathname.match(/^\/logist\/orders\/([^/]+)\/waiting$/);
    return match ? decodeURIComponent(match[1]) : null;
  }, [pathname]);
  const previousOrdersRef = useRef<
    OrdersProjection | null
  >(null);
  const previousOrderIdsRef = useRef<readonly string[]>([]);
  const notificationBaselineRef = useRef<OrdersProjection | null>(null);
  const notificationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notificationGenerationRef = useRef(presentationLifecycle.generation);
  const detailRefreshQueueRef = useRef<OrderDetailRefreshQueue | null>(null);
  const timeoutKeysRef = useRef(new Set<string>());
  const logistPickupSoonStateRef = useRef(new Map<string, boolean>());
  // React Native can report `unknown` while the native bridge is starting.
  // Keep foreground synchronization alive until the app explicitly becomes
  // inactive or backgrounded; otherwise it would only resume after a manual
  // refresh or a later lifecycle transition.
  const [appState, setAppState] = useState(() => AppState.currentState ?? 'active');
  const isAppForeground = appState !== 'background' && appState !== 'inactive';

  useLayoutEffect(() => presentationLifecycle.register('orders', async () => {
    if (!currentUser || currentUser.role === 'driver') return;
    const generation = presentationLifecycle.generation;
    // Include orders that disappeared from the operational list while away,
    // so a later terminal detail cannot replay cancellation/completion.
    const knownIds = new Set(store.getSnapshot().orderIds);
    await store.refreshNotificationBaseline({
      // Only a genuinely cold baseline may share the first pending screen read.
      // Resume/push reconciliation still requires a post-background snapshot.
      reuseInitialPending: (currentUser.role === 'dispatcher' || currentUser.role === 'admin') && generation === 0 && store.getSnapshot().lastSuccessfulSyncAt === null,
    });
    if (generation !== presentationLifecycle.generation) throw new Error('Order baseline interrupted.');
    const snapshot = store.getSnapshot();
    if (snapshot.error || snapshot.status !== 'success') throw new Error('Order baseline unavailable.');
    for (const id of snapshot.orderIds) knownIds.add(id);
    // Admin banners use the independent vehicle baseline and operational list,
    // not per-order attention reasons. Open detail and realtime reads stay fresh.
    const ids = currentUser.role === 'admin' ? [] : [...knownIds];
    // Canonical catch-up for logist/dispatcher: compact lists can omit reasons.
    const details = await Promise.allSettled([0, 1].map(async () => {
      while (ids.length) {
        if (generation !== presentationLifecycle.generation) throw new Error('Order baseline interrupted.');
        const id = ids.shift();
        if (id) await (currentUser.role === 'dispatcher' && generation > 0
          ? store.getFreshOrder(id) : store.getOrder(id)).catch((error: unknown) => {
          const status = (error as { status?: number; statusCode?: number }).status
            ?? (error as { statusCode?: number }).statusCode;
          if (status !== 403 && status !== 404) throw error;
        });
      }
    }));
    if (details.some((result) => result.status === 'rejected')) throw new Error('Canonical order baseline unavailable.');
    if (generation !== presentationLifecycle.generation) throw new Error('Order baseline interrupted.');
    if (notificationTimerRef.current) clearTimeout(notificationTimerRef.current);
    notificationTimerRef.current = null;
    notificationBaselineRef.current = null;
    previousOrdersRef.current = store.getSnapshot().ordersById;
    previousOrderIdsRef.current = store.getSnapshot().orderIds;
    logistPickupSoonStateRef.current = new Map(Object.values(store.getSnapshot().ordersById)
      .map((order) => [order.id, Boolean(getLogistPickupSoonNotification(order))]));
  }), [currentUser, presentationLifecycle, store]);

  useEffect(() => {
    const queue = new OrderDetailRefreshQueue((orderId) => store.getOrder(orderId));
    detailRefreshQueueRef.current = queue;
    return () => {
      if (detailRefreshQueueRef.current === queue) {
        detailRefreshQueueRef.current = null;
      }
      queue.dispose();
    };
  }, [store]);

  useEffect(() => {
    if (currentUser?.role !== 'logist') return;
    void store.ensureLoaded();
  }, [currentUser?.id, currentUser?.role, store]);

  useEffect(() => {
    const currentSnapshot = store.getSnapshot();
    previousOrdersRef.current = currentSnapshot.status === 'success'
      ? currentSnapshot.ordersById
      : null;
    previousOrderIdsRef.current = currentSnapshot.orderIds;

    const flushNotifications = () => {
      notificationTimerRef.current = null;
      const notificationBaseline = notificationBaselineRef.current;
      notificationBaselineRef.current = null;
      const latestSnapshot = store.getSnapshot();
      if (
        !notificationBaseline
        || !presentationLifecycle.canPresent
        || notificationGenerationRef.current !== presentationLifecycle.generation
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

    const unsubscribe = store.subscribe((change) => {
      const nextSnapshot = store.getSnapshot();
      if (nextSnapshot.status !== 'success') return;

      const previousOrders = previousOrdersRef.current;
      if (
        previousOrders
        && (
          currentUser?.role === 'admin'
          || currentUser?.role === 'logist'
          || currentUser?.role === 'dispatcher'
        )
      ) {
        const nextOrderIds = new Set(nextSnapshot.orderIds);
        const ingestedTerminalIds = new Set<string>();
        let shouldInvalidateArchives = false;
        for (const previousOrderId of previousOrderIdsRef.current) {
          if (nextOrderIds.has(previousOrderId)) continue;
          const previousOrder = previousOrders[previousOrderId];
          const currentOrder = nextSnapshot.ordersById[previousOrderId];
          if (currentOrder?.status === 'completed' || currentOrder?.status === 'cancelled') {
            archiveStore.ingest(currentOrder, { targeted: currentUser?.role === 'logist' || (currentUser?.role === 'dispatcher' && Boolean(realtime)) });
            ingestedTerminalIds.add(currentOrder.id);
          } else if (previousOrder && isOpenOrder(previousOrder)) {
            shouldInvalidateArchives = true;
            detailRefreshQueueRef.current?.enqueue(previousOrderId);
          }
        }
        if (shouldInvalidateArchives) archiveStore.invalidateTerminalCaches();
        for (const order of Object.values(nextSnapshot.ordersById)) {
          const previousOrder = previousOrders[order.id];
          if (
            (order.status === 'completed' || order.status === 'cancelled')
            && !ingestedTerminalIds.has(order.id)
            && (!previousOrder || hasOrderListProjectionChanged(previousOrder, order))
          ) {
            archiveStore.ingest(order, {
              targeted: currentUser?.role === 'logist' || (currentUser?.role === 'dispatcher' && Boolean(realtime)),
              passiveRead: currentUser?.role === 'logist' && change?.kind === 'detail_read'
                && change.orderId === order.id && (!previousOrder || !isOpenOrder(previousOrder)),
            });
          }
        }
      }
      if (previousOrders && !store.isLocalMutationInFlight) {
        if (!presentationLifecycle.canPresent) {
          previousOrdersRef.current = nextSnapshot.ordersById;
          previousOrderIdsRef.current = nextSnapshot.orderIds;
          notificationBaselineRef.current = null;
          return;
        }
        if (!notificationBaselineRef.current) {
          notificationBaselineRef.current = previousOrders;
          notificationGenerationRef.current = presentationLifecycle.generation;
        }
        if (notificationTimerRef.current) {
          clearTimeout(notificationTimerRef.current);
        }
        notificationTimerRef.current = setTimeout(flushNotifications, IN_APP_NOTIFICATION_BATCH_MS);

        // Push events target the changed resource directly. This bounded queue
        // is only a compatibility fallback for list transitions observed when
        // a data-event is delayed or lost; it never scans every open order.
        if (
          !realtime && (currentUser?.role === 'admin'
          || currentUser?.role === 'logist'
          || currentUser?.role === 'dispatcher')
        ) {
          for (const order of Object.values(nextSnapshot.ordersById)) {
            const previousOrder = previousOrders[order.id];
            if (
              !previousOrder
              || !isOpenOrder(order)
              || !hasOrderListProjectionChanged(previousOrder, order)
            ) {
              continue;
            }
            detailRefreshQueueRef.current?.enqueue(order.id);
          }
        }
      }
      previousOrdersRef.current = nextSnapshot.ordersById;
      previousOrderIdsRef.current = nextSnapshot.orderIds;
    });
    return () => {
      unsubscribe();
      if (notificationTimerRef.current) {
        clearTimeout(notificationTimerRef.current);
        notificationTimerRef.current = null;
      }
      notificationBaselineRef.current = null;
    };
  }, [archiveStore, currentUser?.id, currentUser?.role, presentationLifecycle, publishNotification, store, waitingOrderId, realtime]);

  useEffect(() => {
    if (!realtime || !currentUser || currentUser.role === 'driver') return;
    return realtime.subscribe(async (batch) => {
      if (batch.resync) {
        if (currentUser.role === 'dispatcher') await store.refreshNotificationBaseline();
        else await store.refresh('silent');
        const snapshot = store.getSnapshot();
        if (snapshot.error) throw snapshot.error;
        for (const order of Object.values(snapshot.ordersById)) realtime.remember({ kind: 'order', id: order.id, version: order.version });
        archiveStore.invalidateTerminalCaches();
        const visible = pathname.match(/^\/(?:dispatcher|logist|admin)\/orders\/([^/]+)/)?.[1];
        if (visible && visible !== 'create') await store.getOrder(visible);
        return;
      }
      const resources = batch.resources.filter((resource) => resource.kind === 'order');
      const changedResources = resources.filter((resource) => resource.version === undefined || resource.version > ((currentUser.role === 'dispatcher'
        ? store.getCanonicalVersion(resource.id)
        : store.getSnapshot().ordersById[resource.id]?.version) ?? 0));
      // Bounded canonical reads preserve notifications and update open detail subscribers.
      await Promise.all([0, 1].map(async () => {
        while (changedResources.length) {
          const resource = changedResources.shift();
          if (resource) {
            if (currentUser.role === 'dispatcher') await store.getOrderAtVersion(resource.id, resource.version);
            else {
              const order = await store.getOrder(resource.id);
              // An event is evidence of a write even when this terminal order was
              // outside the workspace and the loaded archive pages before now.
              if (currentUser.role === 'logist') archiveStore.ingest(order, { targeted: true });
            }
          }
        }
      }));
      if (!resources.length && batch.resources.some((resource) => ['vehicle', 'user', 'shift'].includes(resource.kind))) {
        await store.refresh('silent');
        if (store.getSnapshot().error) throw store.getSnapshot().error;
      }
    });
  }, [realtime, currentUser, pathname, archiveStore, store]);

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
      if (state === 'active' && !realtime) {
        void store.refresh('silent');
      }
    });
    return () => subscription.remove();
  }, [currentUser, store, realtime]);

  useEffect(() => {
    const pollable = service as OrdersService & { pollingIntervalMs?: number };
    if (!currentUser || !isAppForeground || realtime) {
      return undefined;
    }

    const intervalMs = currentUser.role === 'logist'
      ? LOGIST_FOREGROUND_POLLING_INTERVAL_MS
      : currentUser.role === 'dispatcher'
        ? DISPATCHER_FOREGROUND_POLLING_INTERVAL_MS
        : pollable.pollingIntervalMs;
    if (!intervalMs) return undefined;

    let cancelled = false;
    let consecutiveFailures = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleNext = () => {
      if (cancelled) return;
      timer = setTimeout(
        pollActiveWorkspaceOrders,
        getOrderPollingDelay(intervalMs, consecutiveFailures),
      );
    };
    const pollActiveWorkspaceOrders = async () => {
      // There is always at most one list request. Successful responses restore
      // the role projection; failures retain cached data and back off instead
      // of keeping every client on a two-second retry loop.
      await store.refresh('silent').catch(() => undefined);
      consecutiveFailures = store.getSnapshot().error
        ? consecutiveFailures + 1
        : 0;
      scheduleNext();
    };

    scheduleNext();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [currentUser, isAppForeground, service, store, realtime]);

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
    <OrderArchiveStoreContext.Provider value={archiveStore}>
      <OrdersStoreContext.Provider value={store}>
        {children}
      </OrdersStoreContext.Provider>
    </OrderArchiveStoreContext.Provider>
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

export function useOrderArchive(
  status: TerminalOrderStatus,
  search = '',
  limit = 50,
) {
  const store = useContext(OrderArchiveStoreContext);
  if (!store) throw new Error('OrdersProvider is required.');
  const normalizedSearch = search.trim().toLocaleLowerCase('uk-UA');
  const entry = useSyncExternalStore(
    store.subscribe,
    () => store.getEntry(status, normalizedSearch),
    () => store.getEntry(status, normalizedSearch),
  );

  useEffect(() => {
    void store.ensureLoaded(status, normalizedSearch, limit);
  }, [limit, normalizedSearch, status, store]);

  return useMemo(() => ({
    ...entry,
    loadMore: () => store.loadMore(status, normalizedSearch),
    refresh: () => store.refresh(status, normalizedSearch, limit),
  }), [entry, limit, normalizedSearch, status, store]);
}
