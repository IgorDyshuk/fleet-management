import { ApiError } from '@project-fleet/api-client';
import type {
  BreakdownReason,
  DriverTrip,
  UrgentRejectionReason,
} from '@project-fleet/shared';

import type {
  AssignVehicleInput,
  CreateOrderInput,
  OrderActiveVehicleShift,
  OrderAttentionChange,
  OrderAssignedVehicle,
  OrderAttentionReason,
  OrderAttentionReasonCode,
  OrderCommandInput,
  OrderCompletionSnapshot,
  OrderDetail,
  OrderFinancialPlan,
  OrderHistoryActor,
  OrderHistoryChange,
  OrderHistoryEntry,
  OrderHistoryField,
  OrderHistoryValue,
  OrderListItem,
  OrderOperationTypeOption,
  ReassignVehicleInput,
  OrderVehicleAssignment,
  OrderVehicleCandidate,
  OrdersService,
  TerminalOrdersPage,
  TerminalOrdersPageRequestOptions,
  UpdateOrderInput,
} from './ordersModel.ts';
import { formatUrgentRejectionReason } from './urgentRejectionPresentation.ts';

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

// Short window for the local/shared mock demo. HTTP always displays and obeys
// the deadline returned by the server.
const MOCK_URGENT_CONFIRMATION_SECONDS = 10;
const MOCK_URGENT_CONFIRMATION_LABEL = '10 секунд';

const breakdownReasonLabels: Record<BreakdownReason, string> = {
  accident: 'ДТП',
  electrical: 'Електрообладнання',
  engine: 'Двигун',
  other: 'Інша причина',
  wheel: 'Колесо',
};

const isDriverConfirmationReason = (
  reason: Pick<OrderAttentionReason, 'code' | 'summary'>,
) =>
  reason.code === 'driver_confirmation_timeout'
  || reason.code === 'driver_rejected'
  || reason.summary.toLocaleLowerCase('uk-UA').includes('водій не підтвердив');

/**
 * A new board assignment resolves issues that were caused by the previous
 * assignment, lack of an available resource or a completed assignment review.
 * `pickup_overdue` still needs operational control, while `pickup_soon` is
 * resolved because a scheduled or confirmed board now owns the upcoming trip.
 */
const attentionCodesResolvedByNewAssignment = new Set<OrderAttentionReasonCode>([
  'assignment_conflict',
  'driver_confirmation_timeout',
  'driver_rejected',
  'manual_attention',
  'order_changed',
  'pickup_soon',
  'resource_unavailable',
]);

const resolveAttentionReasonsAfterAssignment = (
  reasons: readonly OrderAttentionReason[] | undefined,
  resolvedAt: string,
) => reasons?.map((reason) => {
  if (
    reason.resolvedAt !== null
    || !attentionCodesResolvedByNewAssignment.has(reason.code)
  ) {
    return {
      ...reason,
      details: reason.details ? { ...reason.details } : null,
      resolvedBy: reason.resolvedBy ? { ...reason.resolvedBy } : null,
    };
  }

  return {
    ...reason,
    details: reason.details ? { ...reason.details } : null,
    resolvedAt,
    resolvedBy: { ...defaultLogist },
  };
});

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

const cloneFinancialPlan = (
  plan: OrderFinancialPlan | null | undefined,
) => (plan
  ? { ...plan, recordedBy: { ...plan.recordedBy } }
  : plan);

const cloneCompletion = (
  completion: OrderCompletionSnapshot | null | undefined,
) => (completion
  ? {
      ...completion,
      driver: { ...completion.driver },
      vehicle: { ...completion.vehicle },
    }
  : completion);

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
  completion: cloneCompletion(order.completion),
  financialPlan: cloneFinancialPlan(order.financialPlan),
});

/**
 * Mock attention reasons are seeded with the demo fixture, so a `pickup_soon`
 * entry can outlive its two-hour window while the app is open. Re-evaluate
 * that time-based reason whenever a mock projection is read so every role
 * receives the same current problem in list and detail data.
 */
const refreshTimeAttentionReasons = <T extends OrderListItem>(
  order: T,
  now: string,
): T => {
  const scheduledAt = Date.parse(order.scheduledAt);
  const nowAt = Date.parse(now);
  if (!Number.isFinite(scheduledAt) || !Number.isFinite(nowAt) || !order.attentionReasons) {
    return order;
  }

  const isTerminal = order.status === 'completed' || order.status === 'cancelled';
  if (isTerminal || scheduledAt > nowAt) {
    return order;
  }

  let changed = false;
  const attentionReasons = order.attentionReasons.map((reason) => {
    if (reason.resolvedAt !== null || reason.code !== 'pickup_soon') {
      return reason;
    }

    changed = true;
    return {
      ...reason,
      code: 'pickup_overdue' as const,
      details: {
        ...(reason.details ?? {}),
        overdueMinutes: Math.max(0, Math.floor((nowAt - scheduledAt) / 60_000)),
      },
      summary: 'Час подачі минув',
    };
  });

  return changed ? { ...order, attentionReasons } : order;
};

const cloneOrders = (orders: readonly OrderListItem[]) => orders.map(cloneOrder);

const encodeTerminalCursor = (order: OrderListItem) => encodeURIComponent(JSON.stringify([
  order.updatedAt ?? order.createdAt,
  order.id,
]));

const decodeTerminalCursor = (cursor: string) => {
  try {
    const value: unknown = JSON.parse(decodeURIComponent(cursor));
    if (
      !Array.isArray(value)
      || value.length !== 2
      || typeof value[0] !== 'string'
      || typeof value[1] !== 'string'
    ) {
      return null;
    }
    return { id: value[1], updatedAt: value[0] };
  } catch {
    return null;
  }
};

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
  onOrderChanged?: (order: OrderDetail, type: 'order.created' | 'order.updated' | 'order.status_changed') => void;
}

export class MockOrdersService implements OrdersService {
  private readonly actor: OrderHistoryActor;

  private readonly assignmentIdempotency = new Map<string, OrderDetail>();

  private readonly createIdempotency = new Map<string, OrderDetail>();

  private readonly pendingUrgentIdempotency = new Map<string, OrderDetail>();

  private readonly commandIdempotency = new Map<string, OrderDetail>();

  private readonly details = new Map<string, Partial<OrderDetail>>();

  private readonly histories = new Map<string, OrderHistoryEntry[]>();

  private readonly now: () => string;

  private orders: OrderListItem[];

  private shouldFail: boolean;

  private readonly listeners = new Set<(order: OrderDetail, type: 'order.created' | 'order.updated' | 'order.status_changed') => void>();

  private readonly onOrderChanged?: MockOrdersServiceOptions['onOrderChanged'];

  constructor({
    actor = defaultDispatcher,
    now = () => new Date().toISOString(),
    orders = [],
    shouldFail = false,
    onOrderChanged,
  }: MockOrdersServiceOptions = {}) {
    this.actor = { ...actor };
    this.now = now;
    this.orders = cloneOrders(orders);
    this.shouldFail = shouldFail;
    this.onOrderChanged = onOrderChanged;
    for (const order of this.orders) {
      this.histories.set(order.id, createSeedHistory(order));
    }
  }

  setShouldFail(shouldFail: boolean) {
    this.shouldFail = shouldFail;
  }

  reset(orders: readonly OrderListItem[]) {
    this.orders = cloneOrders(orders);
    this.details.clear();
    this.histories.clear();
    this.assignmentIdempotency.clear();
    this.createIdempotency.clear();
    this.commandIdempotency.clear();
    this.pendingUrgentIdempotency.clear();
    for (const order of this.orders) {
      this.histories.set(order.id, createSeedHistory(order));
    }
    for (const order of this.orders) {
      void this.getOrder(order.id).then((detail) => this.publish(detail, 'order.updated'));
    }
  }

  subscribe(listener: (order: OrderDetail, type: 'order.created' | 'order.updated' | 'order.status_changed') => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private publish(order: OrderDetail, type: 'order.created' | 'order.updated' | 'order.status_changed') {
    const snapshot = cloneOrder(order);
    this.onOrderChanged?.(snapshot, type);
    for (const listener of this.listeners) {
      listener(snapshot, type);
    }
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

  async listVehicleCandidates(): Promise<readonly OrderVehicleCandidate[]> {
    return [];
  }

  async createOrder(input: CreateOrderInput): Promise<OrderDetail> {
    await Promise.resolve();
    if (this.shouldFail) {
      throw new Error('Mock orders request failed.');
    }
    if (!input.idempotencyKey.trim()) {
      throw new Error('Create order idempotency key is required.');
    }
    const previousResult = this.createIdempotency.get(input.idempotencyKey);
    if (previousResult) {
      return cloneOrder(previousResult);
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
    this.createIdempotency.set(input.idempotencyKey, cloneOrder(detail));
    this.publish(detail, 'order.created');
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
    const isReassignment = current.status === 'assigned'
      && ['scheduled', 'confirmed'].includes(current.assignment?.status ?? '');
    if (!['created', 'waiting_logist'].includes(current.status) && !isReassignment) {
      throw new ApiError({
        code: 'ORDER_ASSIGNMENT_NOT_ALLOWED',
        kind: 'validation',
        message: 'Змінити призначення можна лише до початку виконання.',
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
    const financialPlan = input.plannedExecutorPaymentMinor == null
      ? current.financialPlan ?? null
      : {
        companyRemainderMinor: current.clientPriceMinor == null
          ? null
          : current.clientPriceMinor - input.plannedExecutorPaymentMinor,
        plannedExecutorPaymentMinor: input.plannedExecutorPaymentMinor,
        recordedAt: updatedAt,
        recordedBy: { ...defaultLogist },
      };
    this.orders[index] = {
      ...this.orders[index],
      activeVehicleShift: cloneActiveVehicleShift(input.activeVehicleShift) ?? null,
      assignedVehicle: cloneAssignedVehicle(input.assignedVehicle) ?? null,
      assignment,
      attentionReasons: resolveAttentionReasonsAfterAssignment(
        current.attentionReasons,
        updatedAt,
      ),
      financialPlan,
      scheduledEndAt: input.estimatedEndAt,
      status: 'assigned',
      tripStage: 'not_started',
      updatedAt,
      version: nextVersion,
    };

    const history = this.histories.get(orderId) ?? [];
    history.push({
      actor: { ...defaultLogist },
      changes: isReassignment
        ? [
          {
            after: input.assignedVehicle.boardNumber,
            afterDisplay: input.assignedVehicle.plateNumber,
            afterSecondaryDisplay: input.assignedVehicle.model,
            before: current.assignedVehicle?.boardNumber ?? null,
            beforeDisplay: current.assignedVehicle?.plateNumber ?? null,
            beforeSecondaryDisplay: current.assignedVehicle?.model ?? null,
            field: 'assignedVehicle',
          },
          { after: 'superseded', before: current.assignment!.status, field: 'assignmentStatus' },
        ]
        : [
          { after: 'assigned', before: current.status, field: 'status' },
          {
            after: input.assignedVehicle.boardNumber,
            afterDisplay: input.assignedVehicle.plateNumber,
            afterSecondaryDisplay: input.assignedVehicle.model,
            before: null,
            field: 'assignedVehicle',
          },
          ...(input.plannedExecutorPaymentMinor == null ? [] : [{
            after: input.plannedExecutorPaymentMinor,
            before: current.financialPlan?.plannedExecutorPaymentMinor ?? null,
            field: 'plannedExecutorPaymentMinor' as const,
          }]),
          ...(financialPlan?.companyRemainderMinor == null ? [] : [{
            after: financialPlan.companyRemainderMinor,
            before: current.financialPlan?.companyRemainderMinor ?? null,
            field: 'companyRemainderMinor' as const,
          }]),
        ],
      id: `${orderId}-history-${nextVersion}`,
      occurredAt: updatedAt,
      orderId,
      summary: isReassignment
        ? `Перепризначено ${input.assignedVehicle.boardNumber}`
        : `Призначено ${input.assignedVehicle.boardNumber}`,
      statusAtChange: 'assigned',
      type: isReassignment ? 'updated' : 'status_changed',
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
    this.publish(updated, isReassignment ? 'order.updated' : 'order.status_changed');
    return cloneOrder(updated);
  }

  async reassignVehicle(
    orderId: string,
    input: ReassignVehicleInput,
  ): Promise<OrderDetail> {
    // The mock already models reassignment atomically inside assignVehicle;
    // keep one scenario implementation while exposing the HTTP-shaped API.
    return this.assignVehicle(orderId, input);
  }

  async confirmAssignmentReview(
    orderId: string,
    input: OrderCommandInput,
  ): Promise<OrderDetail> {
    const previous = this.commandIdempotency.get(input.idempotencyKey);
    if (previous) return cloneOrder(previous);

    const current = await this.getOrder(orderId);
    const version = current.version ?? 1;
    if (input.expectedVersion !== version) {
      throw new ApiError({ code: 'ORDER_VERSION_CONFLICT', kind: 'conflict', message: 'Замовлення вже було змінено іншим користувачем.' });
    }
    if (
      current.status !== 'assigned'
      || !['scheduled', 'confirmed'].includes(current.assignment?.status ?? '')
      || !current.attentionReasons?.some((reason) => reason.code === 'order_changed' && reason.resolvedAt === null)
    ) {
      throw new ApiError({ code: 'ASSIGNMENT_REVIEW_NOT_REQUIRED', kind: 'validation', message: 'Поточне призначення більше не потребує перевірки.' });
    }

    const resolvedAt = this.now();
    const updated = await this.updateOperationalOrder(current, {
      actor: { ...defaultLogist },
      attentionReasons: current.attentionReasons.map((reason) => reason.code === 'order_changed' && reason.resolvedAt === null
        ? { ...reason, resolvedAt, resolvedBy: { ...defaultLogist } }
        : reason),
      summary: 'Логіст підтвердив актуальність призначеного борта',
      type: 'order.updated',
    }, version);
    this.commandIdempotency.set(input.idempotencyKey, updated);
    return updated;
  }

  async reportInProgressProblem(
    _orderId: string,
    _input: OrderCommandInput,
  ): Promise<OrderDetail> {
    throw new ApiError({
      code: 'VEHICLE_REPAIR_REQUIRES_IDLE_BOARD',
      kind: 'validation',
      message: 'Не можна переводити борт у ремонт під час виконання замовлення. Спочатку скасуйте замовлення, потім оформіть ремонт борта.',
    });
  }

  async cancelOrder(
    orderId: string,
    input: OrderCommandInput,
  ): Promise<OrderDetail> {
    const previous = this.commandIdempotency.get(input.idempotencyKey);
    if (previous) return cloneOrder(previous);

    const current = await this.getOrder(orderId);
    const version = current.version ?? 1;
    if (input.expectedVersion !== version) {
      throw new ApiError({ code: 'ORDER_VERSION_CONFLICT', kind: 'conflict', message: 'Замовлення вже було змінено іншим користувачем.' });
    }
    if (current.status === 'completed') {
      throw new ApiError({ code: 'ORDER_ALREADY_COMPLETED', kind: 'validation', message: 'Завершене замовлення вже не можна скасувати.' });
    }
    if (current.status === 'cancelled') {
      return current;
    }

    const resolvedAt = this.now();
    const updated = await this.updateOperationalOrder(current, {
      actor: { ...defaultLogist },
      assignment: current.assignment
        ? { ...current.assignment, confirmationExpiresAt: null, status: 'cancelled' }
        : null,
      attentionReasons: current.attentionReasons?.map((reason) =>
        reason.resolvedAt === null
          ? { ...reason, resolvedAt, resolvedBy: { ...defaultLogist } }
          : reason),
      status: 'cancelled',
      summary: 'Логіст скасував замовлення',
      type: 'order.status_changed',
    }, version);
    this.commandIdempotency.set(input.idempotencyKey, updated);
    return updated;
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
    const timedOutVehicle = current.assignedVehicle;
    const timedOutDriver = current.activeVehicleShift?.driver ?? null;
    const reason = outcome === 'timed_out'
      ? { code: 'driver_confirmation_timeout' as const, source: 'system' as const, summary: `Водій не підтвердив готовність протягом ${MOCK_URGENT_CONFIRMATION_LABEL}` }
      : { code: 'manual_attention' as const, source: 'logist' as const, summary: 'Водій не підтвердив готовність — потрібне нове призначення' };
    const attentionReasons = [
      ...(current.attentionReasons ?? []).filter((item) => {
        if (item.resolvedAt !== null) return false;
        if (isDriverConfirmationReason(reason)) return !isDriverConfirmationReason(item);
        return item.code !== 'manual_attention' && !isDriverConfirmationReason(item);
      }),
      {
        ...reason,
        detectedAt: updatedAt,
        details: outcome === 'timed_out'
          ? {
            confirmationWindowSeconds: MOCK_URGENT_CONFIRMATION_SECONDS,
            driverId: timedOutDriver?.id ?? null,
            driverName: timedOutDriver?.name ?? null,
            vehicleBoardNumber: timedOutVehicle?.boardNumber ?? null,
            vehicleId: timedOutVehicle?.id ?? null,
            vehicleModel: timedOutVehicle?.model ?? null,
            vehiclePlateNumber: timedOutVehicle?.plateNumber ?? null,
          }
          : { action: 'pending_assignment_cancelled' },
        resolvedAt: null,
        resolvedBy: null,
      },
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
    this.publish(updated, 'order.status_changed');
    return cloneOrder(updated);
  }

  /** Shared-scenario bridge: the active driver accepted a linked urgent trip. */
  async confirmUrgentAssignment(orderId: string, driverName: string): Promise<OrderDetail> {
    const current = await this.getOrder(orderId);
    if (current.status !== 'assigned' || current.assignment?.status !== 'pending_driver') {
      return current;
    }
    return this.updateOperationalOrder(current, {
      assignment: { ...current.assignment, status: 'confirmed', confirmationExpiresAt: null },
      summary: `${driverName} підтвердив готовність`,
      type: 'order.status_changed',
    });
  }

  /** Shared-scenario bridge: the driver declined the linked urgent trip. */
  async rejectUrgentAssignment(
    orderId: string,
    reason: UrgentRejectionReason,
    comment: string | null,
    driverName: string,
    driverId?: string,
  ): Promise<OrderDetail> {
    const current = await this.getOrder(orderId);
    if (current.status !== 'assigned' || current.assignment?.status !== 'pending_driver') {
      return current;
    }
    const reasonLabel = formatUrgentRejectionReason(reason);
    const summary = comment?.trim()
      ? `Водій відмовився: ${reasonLabel}. ${comment.trim()}`
      : `Водій відмовився: ${reasonLabel}`;
    const driverActor: OrderHistoryActor = {
      id: driverId?.trim() || `driver-${driverName}`,
      name: driverName,
      role: 'driver',
    };
    const rejectedVehicle = current.assignedVehicle;
    return this.returnUrgentOrderToQueue(current, {
      attentionCode: reason === 'timeout' ? 'driver_confirmation_timeout' : 'driver_rejected',
      attentionDetails: reason === 'timeout'
        ? {
          confirmationWindowSeconds: MOCK_URGENT_CONFIRMATION_SECONDS,
          driverId: driverActor.id,
          driverName: driverActor.name,
          vehicleBoardNumber: rejectedVehicle?.boardNumber ?? null,
          vehicleId: rejectedVehicle?.id ?? null,
          vehicleModel: rejectedVehicle?.model ?? null,
          vehiclePlateNumber: rejectedVehicle?.plateNumber ?? null,
        }
        : {
          driverComment: comment?.trim() || null,
          driverId: driverActor.id,
          driverName: driverActor.name,
          driverRejectionReason: reason,
          vehicleBoardNumber: rejectedVehicle?.boardNumber ?? null,
          vehicleId: rejectedVehicle?.id ?? null,
          vehicleModel: rejectedVehicle?.model ?? null,
          vehiclePlateNumber: rejectedVehicle?.plateNumber ?? null,
        },
      attentionSummary: reason === 'timeout'
        ? `Водій не підтвердив готовність протягом ${MOCK_URGENT_CONFIRMATION_LABEL}`
        : summary,
      historySummary: `${driverName} відмовився від термінового замовлення`,
      assignmentStatus: reason === 'timeout' ? 'timed_out' : 'cancelled',
      source: reason === 'timeout' ? 'system' : 'driver',
      actor: reason === 'timeout'
        ? { id: 'system', name: 'Система', role: 'system' }
        : driverActor,
    });
  }

  /**
   * The pending urgent driver reported a confirmed board breakdown. The order
   * is returned once, with the board loss as its single actionable reason.
   */
  async rejectUrgentAssignmentForVehicleBreakdown(
    orderId: string,
    input: {
      breakdownComment: string | null;
      breakdownReason: BreakdownReason;
      driver: OrderHistoryActor;
    },
  ): Promise<OrderDetail> {
    const current = await this.getOrder(orderId);
    if (current.status !== 'assigned' || current.assignment?.status !== 'pending_driver') {
      return current;
    }

    const breakdownLabel = breakdownReasonLabels[input.breakdownReason];
    const breakdownDescription = input.breakdownComment?.trim()
      ? `${breakdownLabel}: ${input.breakdownComment.trim()}`
      : breakdownLabel;
    return this.returnUrgentOrderToQueue(current, {
      assignmentStatus: 'cancelled',
      attentionCode: 'resource_unavailable',
      attentionDetails: {
        breakdownReason: input.breakdownReason,
        driverRejectionReason: 'vehicle_problem',
      },
      attentionSummary: 'Борт став несправним — потрібне нове призначення',
      historySummary: `${input.driver.name} відмовився від термінового замовлення через несправність борта: ${breakdownDescription}`,
      replaceActiveAttentionReasons: true,
      source: 'system',
      actor: input.driver,
    });
  }

  /** Shared-scenario bridge: changes made in the driver app update the order projection. */
  async synchronizeTripProgress(orderId: string, trip: DriverTrip): Promise<OrderDetail> {
    const current = await this.getOrder(orderId);
    const next = trip.status === 'completed'
      ? { status: 'completed' as const, tripStage: 'completed' as const, assignmentStatus: 'completed' as const }
      : trip.status === 'departed_to_pickup'
        ? { status: 'in_progress' as const, tripStage: 'departed_to_pickup' as const, assignmentStatus: current.assignment?.status ?? 'confirmed' }
        : trip.status === 'arrived_pickup'
          ? { status: 'in_progress' as const, tripStage: 'arrived_pickup' as const, assignmentStatus: current.assignment?.status ?? 'confirmed' }
          : trip.status === 'departed_to_destination'
            ? { status: 'in_progress' as const, tripStage: 'departed_to_destination' as const, assignmentStatus: current.assignment?.status ?? 'confirmed' }
            : null;
    if (!next || (current.status === next.status && current.tripStage === next.tripStage)) return current;
    const completion = next.status === 'completed'
      && current.activeVehicleShift
      && current.assignedVehicle
      ? {
          completedAt: trip.completedAt ?? this.now(),
          driver: { ...current.activeVehicleShift.driver },
          shiftId: current.activeVehicleShift.id,
          vehicle: { ...current.assignedVehicle },
        }
      : current.completion ?? null;
    return this.updateOperationalOrder(current, {
      assignment: current.assignment ? { ...current.assignment, status: next.assignmentStatus } : null,
      completion,
      status: next.status,
      tripStage: next.tripStage,
      summary: next.status === 'completed' ? 'Замовлення виконано водієм' : 'Водій оновив етап виконання',
      type: 'order.status_changed',
    });
  }

  /** Keep the driver on assigned orders derived from the Fleet active shift. */
  async synchronizeVehicleShift(vehicleId: string, activeVehicleShift: OrderActiveVehicleShift | null) {
    const matches = this.orders.filter((order) =>
      order.assignedVehicle?.id === vehicleId && order.status !== 'completed' && order.status !== 'cancelled',
    );
    for (const order of matches) {
      const detail = await this.getOrder(order.id);
      const updated: OrderDetail = { ...detail, activeVehicleShift: cloneActiveVehicleShift(activeVehicleShift) ?? null };
      const index = this.orders.findIndex((candidate) => candidate.id === order.id);
      this.orders[index] = { ...this.orders[index], activeVehicleShift: updated.activeVehicleShift };
      this.details.set(order.id, updated);
      this.publish(updated, 'order.updated');
    }
  }

  /**
   * A broken board releases all unfinished work, including trips already
   * underway. Fleet closes those trips; Orders must return them to the queue.
   */
  async releaseFutureVehicleAssignments(
    vehicleId: string,
    input: {
      breakdownReason?: BreakdownReason;
      summary?: string;
    } = {},
  ) {
    const summary = input.summary ?? 'Борт став недоступним через поломку — потрібне нове призначення';
    const matches = this.orders.filter((order) =>
      order.assignedVehicle?.id === vehicleId
      && ['assigned', 'in_progress'].includes(order.status),
    );
    for (const order of matches) {
      const current = await this.getOrder(order.id);
      await this.returnUrgentOrderToQueue(current, {
        attentionCode: 'resource_unavailable',
        attentionDetails: input.breakdownReason
          ? { breakdownReason: input.breakdownReason }
          : undefined,
        attentionSummary: summary,
        historySummary: summary,
        assignmentStatus: current.assignment?.status === 'pending_driver' ? 'cancelled' : 'superseded',
        source: 'system',
      });
    }
  }

  private async returnUrgentOrderToQueue(
    current: OrderDetail,
    input: {
      assignmentStatus: 'cancelled' | 'superseded' | 'timed_out';
      attentionCode: OrderAttentionReason['code'];
      attentionDetails?: OrderAttentionReason['details'];
      attentionSummary: string;
      actor?: OrderHistoryActor;
      historySummary: string;
      replaceActiveAttentionReasons?: boolean;
      source: OrderAttentionReason['source'];
    },
  ): Promise<OrderDetail> {
    const version = current.version ?? 1;
    const now = this.now();
    const nextVersion = version + 1;
    const responseIdentityDetails: NonNullable<OrderAttentionReason['details']> = {
      driverId: current.activeVehicleShift?.driver.id ?? (input.actor?.role === 'driver' ? input.actor.id : null),
      driverName: current.activeVehicleShift?.driver.name ?? (input.actor?.role === 'driver' ? input.actor.name : null),
      vehicleBoardNumber: current.assignedVehicle?.boardNumber ?? null,
      vehicleId: current.assignedVehicle?.id ?? null,
      vehicleModel: current.assignedVehicle?.model ?? null,
      vehiclePlateNumber: current.assignedVehicle?.plateNumber ?? null,
      ...(input.attentionDetails ?? {}),
    };
    const attentionReasons = [
      ...(current.attentionReasons ?? []).filter((reason) =>
        reason.resolvedAt !== null
        || (!input.replaceActiveAttentionReasons && !isDriverConfirmationReason(reason)),
      ),
      {
        code: input.attentionCode,
        detectedAt: now,
        details: responseIdentityDetails,
        resolvedAt: null,
        resolvedBy: null,
        source: input.source,
        summary: input.attentionSummary,
      },
    ];
    const assignment = current.assignment && input.assignmentStatus === 'timed_out'
      ? { ...current.assignment, status: 'timed_out' as const }
      : null;
    return this.updateOperationalOrder(current, {
      activeVehicleShift: null,
      assignedVehicle: null,
      assignment,
      attentionReasons,
      status: 'waiting_logist',
      tripStage: null,
      summary: input.historySummary,
      type: 'order.status_changed',
      version: nextVersion,
      actor: input.actor,
    }, version);
  }

  private async updateOperationalOrder(
    current: OrderDetail,
    patch: Partial<OrderDetail> & {
      actor?: OrderHistoryActor;
      summary: string;
      type: 'order.updated' | 'order.status_changed';
      version?: number;
    },
    expectedVersion = current.version ?? 1,
  ): Promise<OrderDetail> {
    const version = expectedVersion;
    const {
      actor = { id: 'mock-scenario', name: 'Mock-сценарій', role: 'system' },
      summary,
      type: eventType,
      version: explicitVersion,
      ...orderPatch
    } = patch;
    const nextVersion = explicitVersion ?? version + 1;
    const index = this.orders.findIndex((order) => order.id === current.id);
    const next: OrderDetail = {
      ...current,
      ...orderPatch,
      updatedAt: this.now(),
      version: nextVersion,
    };
    this.orders[index] = { ...next };
    const history = this.histories.get(current.id) ?? [];
    history.push({
      actor,
      changes: [{ after: next.status, before: current.status, field: 'status' }],
      id: `${current.id}-history-${nextVersion}`,
      occurredAt: next.updatedAt ?? this.now(),
      orderId: current.id,
      summary,
      statusAtChange: next.status,
      type: eventType === 'order.updated' ? 'updated' : 'status_changed',
      version: nextVersion,
      versionAfter: nextVersion,
      versionBefore: version,
    });
    this.histories.set(current.id, history);
    const detail: OrderDetail = { ...next, historyCount: Math.max(history.length - 1, 0) };
    this.details.set(current.id, detail);
    this.publish(detail, eventType);
    return cloneOrder(detail);
  }

  hasUnfinishedWorkForVehicle(vehicleId: string) {
    return this.orders.some((order) => order.status !== 'completed' && order.status !== 'cancelled' && order.assignedVehicle?.id === vehicleId);
  }

  hasUnfinishedWorkForDriver(userId: string) {
    return this.orders.some((order) =>
      order.status !== 'completed' && order.status !== 'cancelled' &&
      order.activeVehicleShift?.driver.id === userId);
  }

  async listOrders(): Promise<OrderListItem[]> {
    // Preserve asynchronous service semantics even when the source is local.
    await Promise.resolve();
    if (this.shouldFail) {
      throw new Error('Mock orders request failed.');
    }
    const now = this.now();
    return cloneOrders(this.orders.map((order) => refreshTimeAttentionReasons(order, now)));
  }

  async listOperationalOrders(options: { signal?: AbortSignal } = {}): Promise<OrderListItem[]> {
    if (options.signal?.aborted) {
      throw new ApiError({ code: 'REQUEST_ABORTED', kind: 'aborted', message: 'Request aborted.' });
    }
    return (await this.listOrders()).filter(
      (order) => order.status !== 'completed' && order.status !== 'cancelled',
    );
  }

  async listTerminalOrdersPage({
    cursor = null,
    limit = 50,
    search = '',
    signal,
    status,
  }: TerminalOrdersPageRequestOptions): Promise<TerminalOrdersPage> {
    if (signal?.aborted) {
      throw new ApiError({ code: 'REQUEST_ABORTED', kind: 'aborted', message: 'Request aborted.' });
    }
    const query = search.trim().toLocaleLowerCase('uk-UA');
    const items = (await this.listOrders())
      .filter((order) => order.status === status)
      .filter((order) => !query || [
        order.orderNumber,
        order.customerName,
        order.pickupAddress,
        order.destinationAddress,
      ].some((value) => value?.toLocaleLowerCase('uk-UA').includes(query)))
      .sort((left, right) => {
        const byUpdatedAt = Date.parse(right.updatedAt ?? right.createdAt)
          - Date.parse(left.updatedAt ?? left.createdAt);
        return byUpdatedAt || right.id.localeCompare(left.id);
      });
    const pageLimit = Math.min(Math.max(limit, 1), 100);
    const decodedCursor = cursor ? decodeTerminalCursor(cursor) : null;
    const offset = decodedCursor
      ? items.findIndex((item) => (
          item.id === decodedCursor.id
          && (item.updatedAt ?? item.createdAt) === decodedCursor.updatedAt
        )) + 1
      : 0;
    if (cursor && (!decodedCursor || offset < 1)) {
      throw new ApiError({
        code: 'ORDERS_CURSOR_INVALID',
        kind: 'validation',
        message: 'Неправильний курсор архіву замовлень.',
      });
    }
    const pageItems = items.slice(offset, offset + pageLimit);
    const nextOffset = offset + pageItems.length;
    const hasMore = nextOffset < items.length;
    return {
      hasMore,
      items: cloneOrders(pageItems),
      nextCursor: hasMore && pageItems.length > 0
        ? encodeTerminalCursor(pageItems.at(-1)!)
        : null,
      totalCount: items.length,
    };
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
    return cloneOrder(refreshTimeAttentionReasons({
      ...order,
      clientPriceMinor: 1250000,
      customerPhone: '+380671234567',
      deceasedWeightKg: order.id === 'mock-order-1245' ? null : 85,
      dispatcherComment: 'Під’їзд з боку внутрішнього двору. Зателефонувати за 10 хвилин.',
      dispatcherName: defaultDispatcher.name,
      historyCount: Math.max(history.length - 1, 0),
      version: history.at(-1)?.version ?? 1,
      ...this.details.get(orderId),
    }, this.now()));
  }

  async listOrderHistory(orderId: string): Promise<OrderHistoryEntry[]> {
    await this.getOrder(orderId);
    const history = this.histories.get(orderId) ?? [];
    return cloneHistory([...history].reverse());
  }

  async listOrderHistoryPage(
    orderId: string,
    options: { cursor?: string | null; limit?: number } = {},
  ) {
    const items = await this.listOrderHistory(orderId);
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
    const offset = options.cursor ? Number.parseInt(options.cursor, 10) : 0;
    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw new ApiError({
        code: 'HISTORY_CURSOR_INVALID',
        kind: 'invalid_response',
        message: 'Неправильний курсор історії замовлення.',
      });
    }
    const page = items.slice(offset, offset + limit);
    const nextOffset = offset + page.length;
    const hasMore = nextOffset < items.length;
    return {
      hasMore,
      items: page,
      nextCursor: hasMore ? String(nextOffset) : null,
    };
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

    const assignmentReviewFields = new Set<OrderHistoryChange['field']>([
      'dispatcherComment',
      'deceasedWeightKg',
      'destinationAddress',
      'operationType',
      'pickupAddress',
      'priority',
      'scheduledAt',
      'serviceClass',
    ]);
    const changedReviewFields = changes
      .filter((change) => assignmentReviewFields.has(change.field))
      .map((change) => change.field);
    const needsAssignmentReview = current.status === 'assigned'
      && ['scheduled', 'confirmed'].includes(current.assignment?.status ?? '')
      && changedReviewFields.length > 0;
    const updatedAt = this.now();
    const attentionReasons = needsAssignmentReview
      ? (() => {
        const previousReason = current.attentionReasons?.find(
          (reason) => reason.code === 'order_changed' && reason.resolvedAt === null,
        );
        const previousFields = previousReason?.details?.changedFields;
        const previousFieldCodes = Array.isArray(previousFields)
          ? previousFields.filter((field): field is string => typeof field === 'string')
          : typeof previousFields === 'string'
            ? previousFields.split(',').map((field) => field.trim()).filter(Boolean)
            : [];
        const currentChanges = changes
          .filter((change) => assignmentReviewFields.has(change.field))
          .map(({ field, before, after }): OrderAttentionChange | null => {
            if (Array.isArray(before) || Array.isArray(after)) return null;
            return { field, before, after };
          })
          .filter((change): change is OrderAttentionChange => change !== null);
        const previousChanges = previousReason?.details?.changes;
        const mergedChanges = Array.isArray(previousChanges)
          ? previousChanges.filter((change): change is OrderAttentionChange => (
            typeof change === 'object'
              && change !== null
              && typeof change.field === 'string'
              && (change.before === null || typeof change.before === 'string' || typeof change.before === 'number')
              && (change.after === null || typeof change.after === 'string' || typeof change.after === 'number')
          )).map((change) => ({ ...change }))
          : [];
        for (const change of currentChanges) {
          const existingIndex = mergedChanges.findIndex((item) => item.field === change.field);
          if (existingIndex >= 0) {
            mergedChanges[existingIndex] = {
              ...mergedChanges[existingIndex],
              after: change.after,
            };
          } else {
            mergedChanges.push(change);
          }
        }
        const nextReviewValues: Partial<Record<OrderHistoryField, OrderHistoryValue>> = {
          deceasedWeightKg: input.deceasedWeightKg ?? null,
          dispatcherComment: nextComment,
          destinationAddress: input.destinationAddress,
          operationType: input.operationType,
          pickupAddress: input.pickupAddress,
          priority: input.priority,
          scheduledAt: input.scheduledAt,
          serviceClass: input.serviceClass,
        };
        const remainingChanges = mergedChanges.filter((change) => {
          const nextValue = nextReviewValues[change.field as OrderHistoryField];
          return !previousReason || nextValue === undefined || nextValue !== change.before;
        });
        if (previousReason && previousChanges && remainingChanges.length === 0) {
          return (current.attentionReasons ?? []).map((reason) => reason.code === 'order_changed' && reason.resolvedAt === null
            ? { ...reason, resolvedAt: updatedAt, resolvedBy: { ...this.actor } }
            : reason);
        }
        const mergedFields = previousChanges
          ? remainingChanges.map((change) => change.field)
          : [...new Set([
            ...previousFieldCodes,
            ...currentChanges.map((change) => change.field),
          ])];
        const nextReason: OrderAttentionReason = {
          code: 'order_changed',
          detectedAt: updatedAt,
          details: {
            changedFields: mergedFields.join(', '),
            changes: remainingChanges,
          },
          resolvedAt: null,
          resolvedBy: null,
          source: 'dispatcher',
          summary: 'Критичні дані замовлення змінилися після призначення',
        };
        let replaced = false;
        const nextReasons = (current.attentionReasons ?? []).map((reason) => {
          if (reason.code !== 'order_changed' || reason.resolvedAt !== null) {
            return reason;
          }
          replaced = true;
          return nextReason;
        });
        return replaced ? nextReasons : [...nextReasons, nextReason];
      })()
      : current.attentionReasons;

    const index = this.orders.findIndex((order) => order.id === orderId);
    this.orders[index] = {
      ...this.orders[index],
      customerName: input.customerName,
      destinationAddress: input.destinationAddress,
      operationType: input.operationType,
      pickupAddress: input.pickupAddress,
      priority: input.priority,
      scheduledAt: input.scheduledAt,
      serviceClass: input.serviceClass,
      attentionReasons,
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
    this.publish(updated, 'order.updated');
    return cloneOrder(updated);
  }
}
