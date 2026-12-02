import type {
  AssignVehicleInput,
  PendingUrgentAssignmentInput,
  OrderCommandInput,
  CreateOrderInput,
  OrderDetail,
  OrderListItem,
  OrdersService,
  ReassignVehicleInput,
  UpdateOrderInput,
} from '@/services/orders/ordersModel';

export type OrdersLoadStatus =
  | 'idle'
  | 'loading'
  | 'refreshing'
  | 'success'
  | 'error';

export interface OrdersSnapshot {
  detailsById: Readonly<Record<string, OrderDetail>>;
  error: Error | null;
  lastSuccessfulSyncAt: string | null;
  orderIds: readonly string[];
  ordersById: Readonly<Record<string, OrderListItem>>;
  status: OrdersLoadStatus;
}

export interface OrdersStoreChange {
  kind: 'detail_read';
  orderId: string;
}

export interface OrderRealtimeEvent {
  order: OrderDetail | OrderListItem;
  type: 'order.created' | 'order.status_changed' | 'order.updated';
}

const emptySnapshot = (): OrdersSnapshot => ({
  detailsById: {},
  error: null,
  lastSuccessfulSyncAt: null,
  orderIds: [],
  ordersById: {},
  status: 'idle',
});

const toError = (cause: unknown) =>
  cause instanceof Error ? cause : new Error('Unknown order error');

const versionOf = (order: OrderListItem | undefined) => order?.version ?? null;

const isTerminalOrder = (order: Pick<OrderListItem, 'status'>) =>
  order.status === 'completed' || order.status === 'cancelled';

const isOlderThanStored = (
  incoming: OrderListItem,
  stored: OrderListItem | undefined,
) => {
  const incomingVersion = versionOf(incoming);
  const storedVersion = versionOf(stored);

  if (storedVersion === null) {
    return false;
  }
  if (incomingVersion === null) {
    return true;
  }
  return incomingVersion < storedVersion;
};

/**
 * Shared, normalized order cache. It intentionally owns no transport: REST
 * remains the source of truth while this store coordinates its projections.
 */
export class OrdersStore {
  private active = true;

  private sessionEpoch = 0;

  activate() {
    this.active = true;
  }

  deactivate() {
    this.active = false;
    this.sessionEpoch += 1;
    this.listRequestSequence += 1;
    this.listRefreshPromise = null;
    this.detailRequests.clear();
    this.canonicalVersions.clear();
    this.writeSequence = 0;
    this.writeSequenceByOrderId.clear();
    this.snapshot = emptySnapshot();
  }

  private async requestForSession<T>(request: () => Promise<T>): Promise<T> {
    const epoch = this.sessionEpoch;
    if (!this.active) throw new Error('Orders session is no longer active.');
    const result = await request();
    if (!this.active || epoch !== this.sessionEpoch) {
      throw new Error('Orders session is no longer active.');
    }
    return result;
  }

  private readonly listeners = new Set<(change?: OrdersStoreChange) => void>();

  private listRequestSequence = 0;

  private localMutationDepth = 0;

  private listRefreshPromise: Promise<void> | null = null;
  private readonly detailRequests = new Map<string, Promise<OrderDetail>>();
  private readonly canonicalVersions = new Map<string, number>();

  private snapshot = emptySnapshot();

  private writeSequence = 0;

  private readonly writeSequenceByOrderId = new Map<string, number>();

  readonly service: OrdersService;

  constructor(service: OrdersService) {
    this.service = service;
  }

  getSnapshot = () => this.snapshot;

  subscribe = (listener: (change?: OrdersStoreChange) => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get isLocalMutationInFlight() {
    return this.localMutationDepth > 0;
  }

  get canCancelOrder() {
    return typeof this.service.cancelOrder === 'function';
  }

  async runLocalMutation<Result>(operation: () => Promise<Result>) {
    this.localMutationDepth += 1;
    try {
      return await operation();
    } finally {
      this.localMutationDepth -= 1;
    }
  }

  async ensureLoaded() {
    if (this.snapshot.status === 'idle' || this.snapshot.status === 'error') {
      await this.refresh('loading');
    }
  }

  refresh(mode: 'loading' | 'refreshing' | 'silent' = 'refreshing') {
    if (!this.active) return Promise.resolve();
    if (this.listRefreshPromise) {
      return this.listRefreshPromise;
    }

    const request = this.refreshInternal(mode);
    const trackedRequest = request.finally(() => {
      if (this.listRefreshPromise === trackedRequest) {
        this.listRefreshPromise = null;
      }
    });
    this.listRefreshPromise = trackedRequest;
    return trackedRequest;
  }

  /** A pre-background request cannot be the fresh resume baseline. */
  async refreshNotificationBaseline(options: { reuseInitialPending?: boolean } = {}) {
    if (this.listRefreshPromise) {
      if (options.reuseInitialPending) return this.listRefreshPromise;
      await this.listRefreshPromise;
    }
    await this.refresh('silent');
  }

  private async refreshInternal(mode: 'loading' | 'refreshing' | 'silent') {
    const requestId = ++this.listRequestSequence;
    const writesBeforeRequest = this.writeSequence;
    const nextStatus = mode === 'silent' ? this.snapshot.status : mode;
    this.publish({
      ...this.snapshot,
      // Keep the stale-data notice visible while a retry is in flight. Only a
      // successful response can prove that the preserved list is current.
      error: this.snapshot.lastSuccessfulSyncAt ? this.snapshot.error : null,
      status: nextStatus,
    });

    try {
      const orders = await (typeof this.service.listOperationalOrders === 'function'
        ? this.service.listOperationalOrders()
        : this.service.listOrders());
      if (requestId !== this.listRequestSequence) {
        return;
      }
      this.applyList(orders, writesBeforeRequest);
      this.publish({
        ...this.snapshot,
        error: null,
        lastSuccessfulSyncAt: new Date().toISOString(),
        status: 'success',
      });
    } catch (cause) {
      if (requestId !== this.listRequestSequence) {
        return;
      }
      this.publish({
        ...this.snapshot,
        error: toError(cause),
        status: this.snapshot.lastSuccessfulSyncAt
          ? 'success'
          : 'error',
      });
    }
  }

  getOrder(orderId: string): Promise<OrderDetail> {
    const pending = this.detailRequests.get(orderId);
    if (pending) return pending;
    const request = this.requestForSession(() => this.service.getOrder(orderId)).then(order => {
      this.applyOrder(order, { isDetail: true, isRead: true });
      return this.snapshot.detailsById[order.id] ?? order;
    }).finally(() => {
      if (this.detailRequests.get(orderId) === request) this.detailRequests.delete(orderId);
    });
    this.detailRequests.set(orderId, request);
    return request;
  }

  /** Resume must not reuse a detail request started in the previous foreground. */
  async getFreshOrder(orderId: string) {
    const epoch = this.sessionEpoch;
    const pending = this.detailRequests.get(orderId);
    if (pending) await pending.catch(() => {});
    if (!this.active || this.sessionEpoch !== epoch) throw new Error('Orders session is no longer active.');
    return this.getOrder(orderId);
  }

  getCanonicalVersion(orderId: string) { return this.canonicalVersions.get(orderId); }

  async getOrderAtVersion(orderId: string, minimumVersion?: number) {
    const order = minimumVersion === undefined
      ? await this.getFreshOrder(orderId) : await this.getOrder(orderId);
    const canonicalVersion = this.getCanonicalVersion(orderId);
    if (minimumVersion !== undefined && (canonicalVersion === undefined || canonicalVersion < minimumVersion)) {
      throw new Error('Canonical order has not reached the realtime event version.');
    }
    return order;
  }

  async createOrder(input: CreateOrderInput) {
    const order = await this.requestForSession(() => this.service.createOrder(input));
    this.applyOrder(order, { isDetail: true, prepend: true });
    return this.snapshot.detailsById[order.id] ?? order;
  }

  async assignVehicle(orderId: string, input: AssignVehicleInput) {
    const order = await this.requestForSession(() => this.service.assignVehicle(orderId, input));
    this.applyOrder(order, { isDetail: true });
    return this.snapshot.detailsById[order.id] ?? order;
  }

  async reassignVehicle(orderId: string, input: ReassignVehicleInput) {
    const order = await this.requestForSession(() => this.service.reassignVehicle(orderId, input));
    this.applyOrder(order, { isDetail: true });
    return this.snapshot.detailsById[order.id] ?? order;
  }

  async cancelPendingUrgentAssignment(orderId: string, input: PendingUrgentAssignmentInput) {
    const order = await this.requestForSession(() => this.service.cancelPendingUrgentAssignment(orderId, input));
    this.applyOrder(order, { isDetail: true });
    return this.snapshot.detailsById[order.id] ?? order;
  }

  async confirmAssignmentReview(orderId: string, input: OrderCommandInput) {
    const order = await this.requestForSession(() => this.service.confirmAssignmentReview(orderId, input));
    this.applyOrder(order, { isDetail: true });
    return this.snapshot.detailsById[order.id] ?? order;
  }

  async cancelOrder(orderId: string, input: OrderCommandInput) {
    if (!this.service.cancelOrder) {
      throw new Error('Скасування замовлення ще не підтримується сервером.');
    }
    const order = await this.requestForSession(() => this.service.cancelOrder!(orderId, input));
    this.applyOrder(order, { isDetail: true });
    return this.snapshot.detailsById[order.id] ?? order;
  }

  async reportInProgressProblem(orderId: string, input: OrderCommandInput) {
    const order = await this.requestForSession(() => this.service.reportInProgressProblem(orderId, input));
    this.applyOrder(order, { isDetail: true });
    return this.snapshot.detailsById[order.id] ?? order;
  }

  async timeoutPendingUrgentAssignment(orderId: string, input: PendingUrgentAssignmentInput) {
    const order = await this.requestForSession(() => this.service.timeoutPendingUrgentAssignment(orderId, input));
    this.applyOrder(order, { isDetail: true });
    return this.snapshot.detailsById[order.id] ?? order;
  }

  async updateOrder(orderId: string, input: UpdateOrderInput) {
    const order = await this.requestForSession(() => this.service.updateOrder(orderId, input));
    this.applyOrder(order, { isDetail: true });
    return this.snapshot.detailsById[order.id] ?? order;
  }

  listVehicleCandidates(orderId: string, durationMinutes?: number) {
    return this.requestForSession(() => this.service.listVehicleCandidates(orderId, durationMinutes));
  }

  /** Entry point for a future WebSocket adapter. No socket is opened here. */
  receiveRealtimeEvent(event: OrderRealtimeEvent) {
    this.applyOrder(event.order, {
      isDetail: 'customerPhone' in event.order || 'dispatcherComment' in event.order,
      prepend: event.type === 'order.created',
    });
  }

  applyOrder(
    incoming: OrderListItem | OrderDetail,
    options: { isDetail?: boolean; isRead?: boolean; prepend?: boolean } = {},
  ) {
    if (!this.active) return false;
    const stored = this.snapshot.ordersById[incoming.id];
    if (isOlderThanStored(incoming, stored)) {
      return false;
    }
    if (options.isDetail && incoming.version !== undefined) this.canonicalVersions.set(incoming.id, incoming.version);

    const ordersById = {
      ...this.snapshot.ordersById,
      [incoming.id]: { ...stored, ...incoming },
    };
    const detailsById = options.isDetail || this.snapshot.detailsById[incoming.id]
      ? {
          ...this.snapshot.detailsById,
          [incoming.id]: {
            ...this.snapshot.detailsById[incoming.id],
            ...stored,
            ...incoming,
          },
        }
      : this.snapshot.detailsById;
    const exists = this.snapshot.orderIds.includes(incoming.id);
    const orderIds = isTerminalOrder(incoming)
      ? this.snapshot.orderIds.filter((id) => id !== incoming.id)
      : exists
        ? this.snapshot.orderIds
        : options.prepend
          ? [incoming.id, ...this.snapshot.orderIds]
          : [...this.snapshot.orderIds, incoming.id];

    this.writeSequence += 1;
    this.writeSequenceByOrderId.set(incoming.id, this.writeSequence);
    this.publish({
      ...this.snapshot,
      detailsById,
      orderIds,
      ordersById,
    }, options.isRead ? { kind: 'detail_read', orderId: incoming.id } : undefined);
    return true;
  }

  private applyList(
    incomingOrders: readonly OrderListItem[],
    writesBeforeRequest: number,
  ) {
    const ordersById: Record<string, OrderListItem> = {
      ...this.snapshot.ordersById,
    };
    const detailsById: Record<string, OrderDetail> = {
      ...this.snapshot.detailsById,
    };
    const incomingIdSet = new Set<string>();
    const incomingIds: string[] = [];
    for (const incoming of incomingOrders) {
      if (!incomingIdSet.has(incoming.id)) {
        incomingIdSet.add(incoming.id);
        incomingIds.push(incoming.id);
      }
      const stored = ordersById[incoming.id];
      if (isOlderThanStored(incoming, stored)) {
        continue;
      }
      ordersById[incoming.id] = { ...stored, ...incoming };
      if (detailsById[incoming.id]) {
        detailsById[incoming.id] = {
          ...detailsById[incoming.id],
          ...stored,
          ...incoming,
        };
      }
    }

    const locallyWrittenAfterRequest = new Set<string>();
    if (writesBeforeRequest !== this.writeSequence) {
      for (const [orderId, sequence] of this.writeSequenceByOrderId) {
        if (sequence > writesBeforeRequest && this.snapshot.ordersById[orderId]) {
          locallyWrittenAfterRequest.add(orderId);
        }
      }
    }

    const retainedIds = new Set(incomingIds);
    for (const orderId of locallyWrittenAfterRequest) retainedIds.add(orderId);
    for (const orderId of Object.keys(ordersById)) {
      if (!retainedIds.has(orderId)) delete ordersById[orderId];
    }
    for (const orderId of Object.keys(detailsById)) {
      if (!retainedIds.has(orderId)) {
        delete detailsById[orderId];
        this.canonicalVersions.delete(orderId);
      }
    }
    for (const [orderId, sequence] of this.writeSequenceByOrderId) {
      if (sequence <= writesBeforeRequest || !retainedIds.has(orderId)) {
        this.writeSequenceByOrderId.delete(orderId);
      }
    }

    const operationalIncomingIds = incomingIds.filter((orderId) => {
      const order = ordersById[orderId];
      return Boolean(order && !isTerminalOrder(order));
    });
    const preserveLocalIds = this.snapshot.orderIds.filter((orderId) => {
      const order = ordersById[orderId];
      return Boolean(!incomingIdSet.has(orderId)
        && locallyWrittenAfterRequest.has(orderId)
        && order
        && !isTerminalOrder(order));
    });
    this.publish({
      ...this.snapshot,
      detailsById,
      orderIds: [...operationalIncomingIds, ...preserveLocalIds],
      ordersById,
    });
  }

  private publish(snapshot: OrdersSnapshot, change?: OrdersStoreChange) {
    this.snapshot = snapshot;
    for (const listener of this.listeners) {
      listener(change);
    }
  }
}
