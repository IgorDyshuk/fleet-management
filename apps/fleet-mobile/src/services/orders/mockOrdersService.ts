import { ApiError } from '@project-fleet/api-client';

import type {
  AssignVehicleInput,
  CreateOrderInput,
  OrderActiveVehicleShift,
  OrderAssignedVehicle,
  OrderAttentionReason,
  OrderDetail,
  OrderHistoryActor,
  OrderHistoryChange,
  OrderHistoryEntry,
  OrderHistoryField,
  OrderHistoryValue,
  OrderListItem,
  OrderOperationTypeOption,
  OrderVehicleAssignment,
  OrdersService,
  UpdateOrderInput,
} from './ordersModel.ts';

const defaultDispatcher: OrderHistoryActor = {
  id: 'mock-dispatcher-ivan',
  name: 'Іван Петренко',
  role: 'dispatcher',
};

const defaultLogist: OrderHistoryActor = {
  id: 'mock-logist-olena',
  name: 'Олена Кравченко',
  role: 'logist',
};

const MOCK_URGENT_CONFIRMATION_SECONDS = 5 * 60;
const MOCK_URGENT_CONFIRMATION_LABEL = '5 хвилин';

const isDriverConfirmationReason = (
  reason: Pick<OrderAttentionReason, 'code' | 'summary'>,
) =>
  reason.code === 'driver_confirmation_timeout'
  || reason.code === 'driver_rejected'
  || reason.summary.toLocaleLowerCase('uk-UA').includes('водій не підтвердив');

const cloneActiveVehicleShift = (
  shift: OrderActiveVehicleShift | null | undefined,
) => (shift ? { ...shift, driver: { ...shift.driver } } : shift);

const cloneAssignedVehicle = (
  vehicle: OrderAssignedVehicle | null | undefined,
) => (vehicle ? { ...vehicle } : vehicle);

const cloneAssignment = (
  assignment: OrderVehicleAssignment | null | undefined,
) => (assignment
  ? { ...assignment, assignedBy: { ...assignment.assignedBy } }
  : assignment);

const cloneAttentionReasons = (
  reasons: readonly OrderAttentionReason[] | undefined,
) => reasons?.map((reason) => ({
  ...reason,
  details: reason.details ? { ...reason.details } : null,
  resolvedBy: reason.resolvedBy ? { ...reason.resolvedBy } : null,
}));

const cloneOrder = <T extends OrderListItem>(order: T): T => ({
  ...order,
  activeVehicleShift: cloneActiveVehicleShift(order.activeVehicleShift),
  assignedVehicle: cloneAssignedVehicle(order.assignedVehicle),
  assignment: cloneAssignment(order.assignment),
  attentionReasons: cloneAttentionReasons(order.attentionReasons),
});

const cloneOrders = (orders: readonly OrderListItem[]) => orders.map(cloneOrder);

const cloneHistory = (entries: readonly OrderHistoryEntry[]) =>
  entries.map((entry) => ({
    ...entry,
    actor: { ...entry.actor },
    changes: entry.changes.map((change) => ({ ...change })),
  }));

const addMinutes = (iso: string, minutes: number) =>
  new Date(new Date(iso).getTime() + minutes * 60_000).toISOString();

const addSeconds = (iso: string, seconds: number) =>
  new Date(new Date(iso).getTime() + seconds * 1_000).toISOString();

const normalizeHistoryValue = (
  value: OrderHistoryValue | undefined,
): OrderHistoryValue => value ?? null;

const createChange = (
  field: OrderHistoryField,
  before: OrderHistoryValue | undefined,
  after: OrderHistoryValue | undefined,
): OrderHistoryChange | null => {
  const normalizedBefore = normalizeHistoryValue(before);
  const normalizedAfter = normalizeHistoryValue(after);
  return normalizedBefore === normalizedAfter
    ? null
    : { after: normalizedAfter, before: normalizedBefore, field };
};

const createSeedHistory = (order: OrderListItem): OrderHistoryEntry[] => {
  const entries: OrderHistoryEntry[] = [
    {
      actor: { ...defaultDispatcher },
      changes: [],
      id: `${order.id}-history-1`,
      occurredAt: order.createdAt,
      orderId: order.id,
      summary: 'Замовлення створено',
      statusAtChange: order.id === 'mock-order-1248' ? 'waiting_logist' : 'created',
      type: 'created',
      versionAfter: 1,
      versionBefore: null,
      version: 1,
    },
  ];

  if (order.id === 'mock-order-1248') {
    entries.push(
      {
        actor: { ...defaultDispatcher },
        changes: [
          {
            after: 'vip',
            before: 'standard',
            field: 'serviceClass',
          },
        ],
        id: `${order.id}-history-2`,
        occurredAt: addMinutes(order.createdAt, 3),
        orderId: order.id,
        summary: 'Оновлено клас обслуговування',
        statusAtChange: 'waiting_logist',
        type: 'updated',
        versionAfter: 2,
        versionBefore: 1,
        version: 2,
      },
      {
        actor: { ...defaultDispatcher },
        changes: [
          {
            after: 'Під’їзд з боку внутрішнього двору. Зателефонувати за 10 хвилин.',
            before: null,
            field: 'dispatcherComment',
          },
        ],
        id: `${order.id}-history-3`,
        occurredAt: addMinutes(order.createdAt, 7),
        orderId: order.id,
        summary: 'Додано примітку',
        statusAtChange: 'waiting_logist',
        type: 'updated',
        versionAfter: 3,
        versionBefore: 2,
        version: 3,
      },
      {
        actor: { ...defaultDispatcher },
        changes: [
          {
            after: order.pickupAddress,
            before: 'вул. Велика Васильківська, 100',
            field: 'pickupAddress',
          },
        ],
        id: `${order.id}-history-4`,
        occurredAt: addMinutes(order.createdAt, 12),
        orderId: order.id,
        summary: 'Оновлено адресу подачі',
        statusAtChange: 'waiting_logist',
        type: 'updated',
        versionAfter: 4,
        versionBefore: 3,
        version: 4,
      },
      {
        actor: { ...defaultDispatcher },
        changes: [
          {
            after: order.scheduledAt,
            before: addMinutes(order.scheduledAt, -40),
            field: 'scheduledAt',
          },
        ],
        id: `${order.id}-history-5`,
        occurredAt: addMinutes(order.createdAt, 20),
        orderId: order.id,
        summary: 'Змінено час подачі',
        statusAtChange: 'waiting_logist',
        type: 'updated',
        versionAfter: 5,
        versionBefore: 4,
        version: 5,
      },
    );
  } else if (order.status !== 'created') {
    entries.push({
      actor: { ...defaultLogist },
      changes: [
        {
          after: order.status,
          before: 'created',
          field: 'status',
        },
      ],
      id: `${order.id}-history-2`,
      occurredAt: addMinutes(order.createdAt, 15),
      orderId: order.id,
      summary: 'Статус замовлення змінено',
      statusAtChange: order.status,
      type: 'status_changed',
      versionAfter: 2,
      versionBefore: 1,
      version: 2,
    });
  }

  return entries;
};

export interface MockOrdersServiceOptions {
  actor?: OrderHistoryActor;
  now?: () => string;
  orders?: readonly OrderListItem[];
  shouldFail?: boolean;
}

export class MockOrdersService implements OrdersService {
  private readonly actor: OrderHistoryActor;

  private readonly assignmentIdempotency = new Map<string, OrderDetail>();

  private readonly pendingUrgentIdempotency = new Map<string, OrderDetail>();

  private readonly details = new Map<string, Partial<OrderDetail>>();

  private readonly histories = new Map<string, OrderHistoryEntry[]>();

  private readonly now: () => string;

  private readonly orders: OrderListItem[];

  private shouldFail: boolean;

  constructor({
    actor = defaultDispatcher,
    now = () => new Date().toISOString(),
    orders = [],
    shouldFail = false,
  }: MockOrdersServiceOptions = {}) {
    this.actor = { ...actor };
    this.now = now;
    this.orders = cloneOrders(orders);
    this.shouldFail = shouldFail;
    for (const order of this.orders) {
      this.histories.set(order.id, createSeedHistory(order));
    }
  }

  setShouldFail(shouldFail: boolean) {
    this.shouldFail = shouldFail;
  }

  async listOperationTypes(): Promise<OrderOperationTypeOption[]> {
    await Promise.resolve();
    if (this.shouldFail) throw new Error('Mock orders request failed.');
    return [
      { code: 'mortuary_pickup', name: 'Забір у морг' },
      { code: 'home_carry_out', name: 'Винос з дому' },
      { code: 'cemetery_procession', name: 'Процесія на кладовище' },
      { code: 'cremation_transit', name: 'Транзит на кремацію' },
    ];
  }

  async createOrder(input: CreateOrderInput): Promise<OrderDetail> {
    await Promise.resolve();
    if (this.shouldFail) {
      throw new Error('Mock orders request failed.');
    }

    const nextNumber = Math.max(
      0,
      ...this.orders.map((order) => Number(order.orderNumber.match(/(\d+)$/)?.[1]) || 0),
    ) + 1;
    const latestCreatedAt = Math.max(
      Number.NEGATIVE_INFINITY,
      ...this.orders.map((order) => new Date(order.createdAt).getTime()),
    );
    const createdAt = new Date(
      Math.max(new Date(this.now()).getTime(), latestCreatedAt + 1),
    ).toISOString();
    const createdAtDate = new Date(createdAt);
    const orderId = `mock-order-${nextNumber}`;
    const order: OrderListItem = {
      activeVehicleShift: null,
      assignedVehicle: null,
      assignment: null,
      attentionReasons: [],
      createdAt,
      customerName: input.customerName,
      destinationAddress: input.destinationAddress,
      id: orderId,
      operationType: input.operationType,
      orderNumber: `PF-${createdAtDate.getFullYear()}-${String(nextNumber).padStart(5, '0')}`,
      pickupAddress: input.pickupAddress,
      priority: input.priority,
      scheduledAt: input.scheduledAt,
      scheduledEndAt: null,
      serviceClass: input.serviceClass,
      status: 'waiting_logist',
      tripStage: null,
      updatedAt: createdAt,
      version: 1,
    };
    const history: OrderHistoryEntry[] = [{
      actor: { ...this.actor },
      changes: [],
      id: `${orderId}-history-1`,
      occurredAt: createdAt,
      orderId,
      summary: 'Замовлення створено',
      statusAtChange: 'waiting_logist',
      type: 'created',
      versionAfter: 1,
      versionBefore: null,
      version: 1,
    }];
    const detail: OrderDetail = {
      ...order,
      clientPriceMinor: input.clientPriceMinor,
      customerPhone: input.customerPhone,
      deceasedWeightKg: input.deceasedWeightKg,
      dispatcherComment: input.dispatcherComment?.trim() || null,
      dispatcherName: this.actor.name,
      historyCount: 0,
      version: 1,
    };

    this.orders.unshift(order);
    this.histories.set(orderId, history);
    this.details.set(orderId, detail);
    return cloneOrder(detail);
  }

  async assignVehicle(
    orderId: string,
    input: AssignVehicleInput,
  ): Promise<OrderDetail> {
    await Promise.resolve();
    if (this.shouldFail) {
      throw new Error('Mock orders request failed.');
    }

    const previousResult = this.assignmentIdempotency.get(input.idempotencyKey);
    if (previousResult) {
      return cloneOrder(previousResult);
    }

    const current = await this.getOrder(orderId);
    const currentVersion = current.version ?? 1;
    if (input.expectedVersion !== currentVersion) {
      throw new ApiError({
        code: 'ORDER_VERSION_CONFLICT',
        kind: 'conflict',
        message: 'Замовлення вже було змінено іншим користувачем.',
      });
    }
    if (!['created', 'waiting_logist'].includes(current.status)) {
      throw new ApiError({
        code: 'ORDER_ASSIGNMENT_NOT_ALLOWED',
        kind: 'validation',
        message: 'Це замовлення вже не очікує призначення.',
      });
    }

    const index = this.orders.findIndex((order) => order.id === orderId);
    const updatedAt = this.now();
    const nextVersion = currentVersion + 1;
    const assignmentStatus = current.priority === 'urgent'
      ? 'pending_driver'
      : 'scheduled';
    const assignment: OrderVehicleAssignment = {
      assignedAt: updatedAt,
      assignedBy: { ...defaultLogist },
      confirmationExpiresAt: current.priority === 'urgent'
        ? addSeconds(updatedAt, MOCK_URGENT_CONFIRMATION_SECONDS)
        : null,
      id: `mock-assignment-${orderId}-${nextVersion}`,
      orderId,
      plannedExecutorPaymentMinor: input.plannedExecutorPaymentMinor ?? null,
      status: assignmentStatus,
      vehicleId: input.assignedVehicle.id,
    };
    this.orders[index] = {
      ...this.orders[index],
      activeVehicleShift: cloneActiveVehicleShift(input.activeVehicleShift) ?? null,
      assignedVehicle: cloneAssignedVehicle(input.assignedVehicle) ?? null,
      assignment,
      scheduledEndAt: input.estimatedEndAt,
      status: 'assigned',
      tripStage: 'not_started',
      updatedAt,
      version: nextVersion,
    };

    const history = this.histories.get(orderId) ?? [];
    history.push({
      actor: { ...defaultLogist },
      changes: [{ after: 'assigned', before: current.status, field: 'status' }],
      id: `${orderId}-history-${nextVersion}`,
      occurredAt: updatedAt,
      orderId,
      summary: `Призначено ${input.assignedVehicle.boardNumber}`,
      statusAtChange: 'assigned',
      type: 'status_changed',
      versionAfter: nextVersion,
      versionBefore: currentVersion,
      version: nextVersion,
    });
    this.histories.set(orderId, history);

    const updated: OrderDetail = {
      ...current,
      ...this.orders[index],
      historyCount: Math.max(history.length - 1, 0),
      version: nextVersion,
    };
    this.details.set(orderId, updated);
    this.assignmentIdempotency.set(input.idempotencyKey, updated);
    return cloneOrder(updated);
  }

  async cancelPendingUrgentAssignment(
    orderId: string,
    input: import('./ordersModel.ts').PendingUrgentAssignmentInput,
  ): Promise<OrderDetail> {
    return this.closePendingUrgentAssignment(orderId, input, 'cancelled');
  }

  async timeoutPendingUrgentAssignment(
    orderId: string,
    input: import('./ordersModel.ts').PendingUrgentAssignmentInput,
  ): Promise<OrderDetail> {
    return this.closePendingUrgentAssignment(orderId, input, 'timed_out');
  }

  private async closePendingUrgentAssignment(
    orderId: string,
    input: import('./ordersModel.ts').PendingUrgentAssignmentInput,
    outcome: 'cancelled' | 'timed_out',
  ): Promise<OrderDetail> {
    await Promise.resolve();
    if (this.shouldFail) throw new Error('Mock orders request failed.');
    const previous = this.pendingUrgentIdempotency.get(input.idempotencyKey);
    if (previous) return cloneOrder(previous);

    const current = await this.getOrder(orderId);
    const version = current.version ?? 1;
    if (input.expectedVersion !== version) {
      throw new ApiError({ code: 'ORDER_VERSION_CONFLICT', kind: 'conflict', message: 'Замовлення вже було змінено іншим користувачем.' });
    }
    if (current.priority !== 'urgent' || current.status !== 'assigned' || current.assignment?.status !== 'pending_driver') {
      throw new ApiError({ code: 'URGENT_ASSIGNMENT_NOT_PENDING', kind: 'validation', message: 'Це призначення вже не очікує рішення водія.' });
    }

    const updatedAt = this.now();
    const nextVersion = version + 1;
    const index = this.orders.findIndex((order) => order.id === orderId);
    const reason = outcome === 'timed_out'
      ? { code: 'driver_confirmation_timeout' as const, source: 'system' as const, summary: `Водій не підтвердив готовність протягом ${MOCK_URGENT_CONFIRMATION_LABEL}` }
      : { code: 'manual_attention' as const, source: 'logist' as const, summary: 'Водій не підтвердив готовність — потрібне нове призначення' };
    const attentionReasons = [
      ...(current.attentionReasons ?? []).filter((item) => item.resolvedAt === null && (
        isDriverConfirmationReason(reason)
          ? !isDriverConfirmationReason(item)
          : item.code !== reason.code
      )),
      { ...reason, detectedAt: updatedAt, details: null, resolvedAt: null, resolvedBy: null },
    ];
    const closedAssignment = outcome === 'timed_out' && current.assignment
      ? { ...current.assignment, status: 'timed_out' as const }
      : null;
    this.orders[index] = {
      ...this.orders[index],
      activeVehicleShift: null,
      assignedVehicle: null,
      assignment: closedAssignment,
      attentionReasons,
      status: 'waiting_logist',
      tripStage: null,
      updatedAt,
      version: nextVersion,
    };
    const history = this.histories.get(orderId) ?? [];
    history.push({
      actor: outcome === 'timed_out' ? { id: 'system', name: 'Система', role: 'system' } : { ...defaultLogist },
      changes: [
        { after: 'waiting_logist', before: 'assigned', field: 'status' },
        { after: outcome === 'timed_out' ? 'timed_out' : 'cancelled', before: 'pending_driver', field: 'assignmentStatus' },
      ],
      id: `${orderId}-history-${nextVersion}`,
      occurredAt: updatedAt,
      orderId,
      summary: outcome === 'timed_out' ? 'Час підтвердження водія минув' : 'Логіст скасував очікування підтвердження водія',
      statusAtChange: 'waiting_logist',
      type: 'status_changed',
      versionAfter: nextVersion,
      versionBefore: version,
      version: nextVersion,
    });
    this.histories.set(orderId, history);
    const updated: OrderDetail = { ...current, ...this.orders[index], historyCount: Math.max(history.length - 1, 0), version: nextVersion };
    this.details.set(orderId, updated);
    this.pendingUrgentIdempotency.set(input.idempotencyKey, updated);
    return cloneOrder(updated);
  }

  async listOrders(): Promise<OrderListItem[]> {
    // Preserve asynchronous service semantics even when the source is local.
    await Promise.resolve();
    if (this.shouldFail) {
      throw new Error('Mock orders request failed.');
    }
    return cloneOrders(this.orders);
  }

  async getOrder(orderId: string): Promise<OrderDetail> {
    await Promise.resolve();
    if (this.shouldFail) {
      throw new Error('Mock orders request failed.');
    }
    const order = this.orders.find((item) => item.id === orderId);
    if (!order) {
      const error = new Error('Order not found.');
      Object.assign(error, { code: 'ORDER_NOT_FOUND' });
      throw error;
    }
    const history = this.histories.get(orderId) ?? [];
    return cloneOrder({
      ...order,
      clientPriceMinor: 1250000,
      customerPhone: '+380671234567',
      deceasedWeightKg: order.id === 'mock-order-1245' ? null : 85,
      dispatcherComment: 'Під’їзд з боку внутрішнього двору. Зателефонувати за 10 хвилин.',
      dispatcherName: defaultDispatcher.name,
      historyCount: Math.max(history.length - 1, 0),
      version: history.at(-1)?.version ?? 1,
      ...this.details.get(orderId),
    });
  }

  async listOrderHistory(orderId: string): Promise<OrderHistoryEntry[]> {
    await this.getOrder(orderId);
    const history = this.histories.get(orderId) ?? [];
    return cloneHistory([...history].reverse());
  }

  async updateOrder(
    orderId: string,
    input: UpdateOrderInput,
  ): Promise<OrderDetail> {
    const current = await this.getOrder(orderId);
    const currentVersion = current.version ?? 1;
    if (input.expectedVersion !== currentVersion) {
      throw new ApiError({
        code: 'ORDER_VERSION_CONFLICT',
        kind: 'conflict',
        message: 'Замовлення вже було змінено іншим користувачем.',
      });
    }
    const nextComment = input.dispatcherComment?.trim() || null;
    const possibleChanges = [
      createChange('clientPriceMinor', current.clientPriceMinor, input.clientPriceMinor),
      createChange('customerName', current.customerName, input.customerName),
      createChange('customerPhone', current.customerPhone, input.customerPhone),
      createChange('deceasedWeightKg', current.deceasedWeightKg, input.deceasedWeightKg),
      createChange('destinationAddress', current.destinationAddress, input.destinationAddress),
      createChange('dispatcherComment', current.dispatcherComment, nextComment),
      createChange('operationType', current.operationType, input.operationType),
      createChange('pickupAddress', current.pickupAddress, input.pickupAddress),
      createChange('priority', current.priority, input.priority),
      createChange('scheduledAt', current.scheduledAt, input.scheduledAt),
      createChange('serviceClass', current.serviceClass, input.serviceClass),
    ];
    const changes = possibleChanges.filter(
      (change): change is OrderHistoryChange => change !== null,
    );
    if (changes.length === 0) {
      return current;
    }

    const index = this.orders.findIndex((order) => order.id === orderId);
    const updatedAt = this.now();
    this.orders[index] = {
      ...this.orders[index],
      customerName: input.customerName,
      destinationAddress: input.destinationAddress,
      operationType: input.operationType,
      pickupAddress: input.pickupAddress,
      priority: input.priority,
      scheduledAt: input.scheduledAt,
      serviceClass: input.serviceClass,
      updatedAt,
      version: currentVersion + 1,
    };
    const history = this.histories.get(orderId) ?? [];
    const nextVersion = currentVersion + 1;
    history.push({
      actor: { ...this.actor },
      changes,
      id: `${orderId}-history-${nextVersion}`,
      occurredAt: updatedAt,
      orderId,
      summary: 'Дані замовлення оновлено',
      statusAtChange: current.status,
      type: 'updated',
      versionAfter: nextVersion,
      versionBefore: currentVersion,
      version: nextVersion,
    });
    this.histories.set(orderId, history);

    const updated: OrderDetail = {
      ...current,
      ...this.orders[index],
      clientPriceMinor: input.clientPriceMinor,
      customerPhone: input.customerPhone,
      deceasedWeightKg: input.deceasedWeightKg ?? null,
      dispatcherComment: nextComment,
      historyCount: Math.max(history.length - 1, 0),
      version: nextVersion,
    };
    this.details.set(orderId, updated);
    return cloneOrder(updated);
  }
}
