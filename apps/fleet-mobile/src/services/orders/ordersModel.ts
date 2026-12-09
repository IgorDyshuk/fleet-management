import type { OrderOperationType } from '@project-fleet/shared';
import { ApiError } from '@project-fleet/api-client';

export type OrderPriority = 'urgent' | 'planned';
export type OrderServiceClass = 'standard' | 'vip';
export type { OrderOperationType } from '@project-fleet/shared';

export interface OrderOperationTypeOption {
  code: OrderOperationType;
  name: string;
}

/**
 * These are user-facing order states for the first mobile list stage.
 * They are intentionally not presented as a final backend enum yet.
 */
export type OrderStatus =
  | 'created'
  | 'waiting_logist'
  | 'assigned'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

/**
 * An order belongs to a board. A driver receives access through the board's
 * active shift and is deliberately not persisted on this assignment.
 */
export type OrderAssignmentStatus =
  | 'scheduled'
  | 'pending_driver'
  | 'confirmed'
  | 'timed_out'
  | 'superseded'
  | 'completed'
  | 'cancelled';

export type OrderTripStage =
  | 'not_started'
  | 'assigned'
  | 'pending_driver'
  | 'departed_to_pickup'
  | 'arrived_pickup'
  | 'departed_to_destination'
  | 'completed'
  | 'rejected'
  | 'reassignment';

export type OrderAttentionReasonCode =
  | 'pickup_overdue'
  | 'pickup_soon'
  | 'driver_rejected'
  | 'driver_confirmation_timeout'
  | 'resource_unavailable'
  | 'assignment_conflict'
  | 'order_changed'
  | 'manual_attention';

export type OrderAttentionSource = 'dispatcher' | 'driver' | 'logist' | 'system';

export interface OrderAssignedVehicle {
  boardNumber: string;
  id: string;
  model: string;
  plateNumber: string | null;
}

export interface OrderCurrentDriver {
  id: string;
  name: string;
}

/** Current board shift. `driver` is derived from this shift, not assignment. */
export interface OrderActiveVehicleShift {
  driver: OrderCurrentDriver;
  id: string;
  startedAt: string;
}

/** Immutable execution identity captured when the trip reaches completed. */
export interface OrderCompletionSnapshot {
  completedAt: string;
  driver: OrderCurrentDriver;
  shiftId: string;
  vehicle: OrderAssignedVehicle;
}

export interface OrderVehicleAssignment {
  assignedAt: string;
  assignedBy: OrderHistoryActor;
  confirmationExpiresAt: string | null;
  id: string;
  orderId: string;
  /** Planning value shared by management roles; never exposed to the driver. */
  plannedExecutorPaymentMinor?: number | null;
  status: OrderAssignmentStatus;
  vehicleId: string;
}

export interface OrderVehicleCandidateAdjacentOrder {
  id: string;
  orderNumber: string;
  scheduledAt: string;
  scheduledEndAt: string | null;
}

/** Server-owned candidate projection used by the logist vehicle picker. */
export interface OrderVehicleCandidate {
  activeShift: {
    driverId: string | null;
    driverName: string | null;
    id: string;
    startedAt: string;
  } | null;
  availability: 'available' | 'warning' | 'unavailable';
  blockedReason: string | null;
  boardNumber: string;
  freeInterval: { endAt: string; startAt: string } | null;
  model: string;
  nextOrder: OrderVehicleCandidateAdjacentOrder | null;
  plateNumber: string | null;
  previousOrder: OrderVehicleCandidateAdjacentOrder | null;
  serviceClass: OrderServiceClass;
  technicalStatus: string;
  vehicleId: string;
  warningReasons: readonly string[];
  warningSources: readonly ('previous_order' | 'next_order')[];
}

/**
 * Persisted financial conditions. They belong to the order so they
 * remain visible after an assignment is refused, timed out or released.
 */
export interface OrderFinancialPlan {
  companyRemainderMinor: number | null;
  plannedExecutorPaymentMinor: number;
  recordedAt: string;
  recordedBy: OrderHistoryActor;
}

export type OrderAttentionDetailValue =
  | boolean
  | number
  | string
  | readonly string[]
  | readonly OrderAttentionChange[]
  | null;

/** Before/after values supplied with an order_changed attention reason. */
export interface OrderAttentionChange {
  after: number | string | null;
  before: number | string | null;
  field: string;
}

export interface OrderAttentionReason {
  code: OrderAttentionReasonCode;
  detectedAt: string;
  details: Readonly<Record<string, OrderAttentionDetailValue>> | null;
  resolvedAt: string | null;
  resolvedBy: OrderHistoryActor | null;
  source: OrderAttentionSource;
  summary: string;
}

export interface OrderListItem {
  /**
   * Shared management projection. These fields stay optional for backwards
   * compatibility with older HTTP responses; mock mode fills them whenever an
   * order has an operational context.
   */
  activeVehicleShift?: OrderActiveVehicleShift | null;
  assignedVehicle?: OrderAssignedVehicle | null;
  assignment?: OrderVehicleAssignment | null;
  attentionReasons?: readonly OrderAttentionReason[];
  completion?: OrderCompletionSnapshot | null;
  createdAt: string;
  customerName: string | null;
  destinationAddress: string;
  financialPlan?: OrderFinancialPlan | null;
  id: string;
  operationType: OrderOperationType;
  pickupAddress: string;
  priority: OrderPriority;
  scheduledAt: string;
  scheduledEndAt?: string | null;
  serviceClass: OrderServiceClass;
  status: OrderStatus;
  tripStage?: OrderTripStage | null;
  updatedAt?: string;
  version?: number;
  orderNumber: string;
}

/** The current driver is a view of the active shift, never of assignment. */
export const getOrderCurrentDriver = (
  order: Pick<OrderListItem, 'activeVehicleShift'>,
) => order.activeVehicleShift?.driver ?? null;

export interface OrderDetail extends OrderListItem {
  customerPhone?: string | null;
  deceasedWeightKg?: number | null;
  clientPriceMinor?: number | null;
  dispatcherName?: string | null;
  dispatcherComment?: string | null;
  version?: number;
  historyCount?: number | null;
}

/** Dispatcher-owned fields required to create a new order. */
export interface CreateOrderInput {
  clientPriceMinor: number;
  customerName: string;
  customerPhone: string;
  deceasedWeightKg: number;
  destinationAddress: string;
  dispatcherComment?: string | null;
  idempotencyKey: string;
  operationType: OrderOperationType;
  pickupAddress: string;
  priority: OrderPriority;
  scheduledAt: string;
  serviceClass: OrderServiceClass;
}

export type OrderHistoryActorRole =
  | 'admin'
  | 'dispatcher'
  | 'driver'
  | 'logist'
  | 'system';

export interface OrderHistoryActor {
  id: string;
  name: string;
  role: OrderHistoryActorRole;
}

export type OrderHistoryEventType =
  | 'created'
  | 'trip_stage_changed'
  | 'updated'
  | 'status_changed';

export type OrderHistoryField =
  | 'attentionReason'
  | 'assignedVehicle'
  | 'assignmentStatus'
  | 'clientPriceMinor'
  | 'companyRemainderMinor'
  | 'customerName'
  | 'customerPhone'
  | 'deceasedWeightKg'
  | 'destinationAddress'
  | 'dispatcherComment'
  | 'operationType'
  | 'pickupAddress'
  | 'plannedExecutorPaymentMinor'
  | 'priority'
  | 'resolvedAttentionCodes'
  | 'scheduledAt'
  | 'serviceClass'
  | 'status'
  | 'tripStage'
  | 'vehicleId';

export type OrderHistoryValue = number | string | string[] | null;

export interface OrderHistoryChange {
  after: OrderHistoryValue;
  /** Optional server-provided human-readable value for the timeline. */
  afterDisplay?: string | null;
  afterSecondaryDisplay?: string | null;
  before: OrderHistoryValue;
  /** Optional server-provided human-readable value for the timeline. */
  beforeDisplay?: string | null;
  beforeSecondaryDisplay?: string | null;
  field: OrderHistoryField;
}

export interface OrderHistoryEntry {
  actor: OrderHistoryActor;
  changes: OrderHistoryChange[];
  id: string;
  occurredAt: string;
  orderId: string;
  summary: string;
  /** Order status at the time of this immutable audit record. */
  statusAtChange: OrderStatus;
  type: OrderHistoryEventType;
  /** Version immediately before the change; creation has no prior version. */
  versionBefore: number | null;
  /**
   * Version produced by the change. The HTTP contract permits `null` for
   * legacy creation entries, so the history UI must not reject the whole audit
   * trail when it receives one.
   */
  versionAfter: number | null;
  version: number | null;
}

/** A stable cursor page returned by the order-history endpoint. */
export interface OrderHistoryPage {
  hasMore: boolean;
  items: OrderHistoryEntry[];
  nextCursor: string | null;
}

/** Dispatcher-owned data. Executor payments and company margin never belong here. */
export interface UpdateOrderInput {
  clientPriceMinor: number;
  customerName: string;
  customerPhone: string;
  deceasedWeightKg?: number | null;
  destinationAddress: string;
  dispatcherComment?: string | null;
  expectedVersion: number;
  operationType: OrderOperationType;
  pickupAddress: string;
  priority: OrderPriority;
  scheduledAt: string;
  serviceClass: OrderServiceClass;
}

/**
 * The board context is supplied only by the local mock composition. A future
 * HTTP adapter will send the vehicle id and let the backend resolve it.
 */
export interface AssignVehicleInput {
  activeVehicleShift: OrderActiveVehicleShift | null;
  assignedVehicle: OrderAssignedVehicle;
  durationMinutes?: number;
  estimatedEndAt: string;
  expectedVersion: number;
  idempotencyKey: string;
  plannedExecutorPaymentMinor?: number | null;
}

export interface ReassignVehicleInput extends AssignVehicleInput {
  reason: string;
}

export interface PendingUrgentAssignmentInput {
  expectedVersion: number;
  idempotencyKey: string;
}

/** A version-safe operational command that does not change order fields. */
export interface OrderCommandInput {
  expectedVersion: number;
  idempotencyKey: string;
}

export interface OrderHistoryRequestOptions {
  signal?: AbortSignal;
}

export interface OrderHistoryPageRequestOptions extends OrderHistoryRequestOptions {
  cursor?: string | null;
  limit?: number;
}

export type TerminalOrderStatus = Extract<OrderStatus, 'cancelled' | 'completed'>;

export interface TerminalOrdersPageRequestOptions {
  cursor?: string | null;
  limit?: number;
  search?: string;
  signal?: AbortSignal;
  status: TerminalOrderStatus;
}

export interface TerminalOrdersPage {
  hasMore: boolean;
  items: OrderListItem[];
  nextCursor: string | null;
  totalCount: number;
}

export interface OrdersService {
  assignVehicle(orderId: string, input: AssignVehicleInput): Promise<OrderDetail>;
  reassignVehicle(orderId: string, input: ReassignVehicleInput): Promise<OrderDetail>;
  /** Available for mock data and the logist HTTP cancellation contract. */
  cancelOrder?(orderId: string, input: OrderCommandInput): Promise<OrderDetail>;
  cancelPendingUrgentAssignment(orderId: string, input: PendingUrgentAssignmentInput): Promise<OrderDetail>;
  confirmAssignmentReview(orderId: string, input: OrderCommandInput): Promise<OrderDetail>;
  createOrder(input: CreateOrderInput): Promise<OrderDetail>;
  listOperationalOrders(options?: { signal?: AbortSignal }): Promise<OrderListItem[]>;
  listOrders(): Promise<OrderListItem[]>;
  listTerminalOrdersPage(
    options: TerminalOrdersPageRequestOptions,
  ): Promise<TerminalOrdersPage>;
  listOperationTypes(): Promise<OrderOperationTypeOption[]>;
  getOrder(orderId: string): Promise<OrderDetail>;
  listOrderHistory(
    orderId: string,
    options?: OrderHistoryRequestOptions,
  ): Promise<OrderHistoryEntry[]>;
  listOrderHistoryPage(
    orderId: string,
    options?: OrderHistoryPageRequestOptions,
  ): Promise<OrderHistoryPage>;
  reportInProgressProblem(orderId: string, input: OrderCommandInput): Promise<OrderDetail>;
  listVehicleCandidates(orderId: string, durationMinutes?: number): Promise<readonly OrderVehicleCandidate[]>;
  timeoutPendingUrgentAssignment(orderId: string, input: PendingUrgentAssignmentInput): Promise<OrderDetail>;
  updateOrder(orderId: string, input: UpdateOrderInput): Promise<OrderDetail>;
}

/**
 * Explicit fallback for builds where the order backend is intentionally not
 * configured. HTTP composition uses HttpOrdersService instead.
 */
export class UnsupportedOrdersService implements OrdersService {
  async assignVehicle(): Promise<OrderDetail> {
    throw new ApiError({
      code: 'ORDERS_HTTP_NOT_IMPLEMENTED',
      kind: 'configuration',
      message: 'HTTP-інтеграцію призначення борта ще не підключено.',
    });
  }

  async createOrder(): Promise<OrderDetail> {
    throw new ApiError({
      code: 'ORDERS_HTTP_NOT_IMPLEMENTED',
      kind: 'configuration',
      message: 'HTTP-інтеграцію замовлень ще не підключено.',
    });
  }

  async reassignVehicle(): Promise<OrderDetail> {
    throw new ApiError({ code: 'ORDERS_HTTP_NOT_IMPLEMENTED', kind: 'configuration', message: 'HTTP-інтеграцію переназначення борта ще не підключено.' });
  }

  async cancelPendingUrgentAssignment(): Promise<OrderDetail> {
    throw new ApiError({ code: 'ORDERS_HTTP_NOT_IMPLEMENTED', kind: 'configuration', message: 'HTTP-інтеграцію очікування водія ще не підключено.' });
  }

  async confirmAssignmentReview(): Promise<OrderDetail> {
    throw new ApiError({ code: 'ORDERS_HTTP_NOT_IMPLEMENTED', kind: 'configuration', message: 'HTTP-інтеграцію перевірки призначення ще не підключено.' });
  }

  async listOrders(): Promise<OrderListItem[]> {
    throw new ApiError({
      code: 'ORDERS_HTTP_NOT_IMPLEMENTED',
      kind: 'configuration',
      message: 'HTTP-інтеграцію замовлень ще не підключено.',
    });
  }

  async listOperationalOrders(): Promise<OrderListItem[]> {
    return this.listOrders();
  }

  async listTerminalOrdersPage(): Promise<TerminalOrdersPage> {
    throw new ApiError({
      code: 'ORDERS_HTTP_NOT_IMPLEMENTED',
      kind: 'configuration',
      message: 'HTTP-архів замовлень ще не підключено.',
    });
  }

  async listOperationTypes(): Promise<OrderOperationTypeOption[]> {
    throw new ApiError({
      code: 'ORDERS_HTTP_NOT_IMPLEMENTED',
      kind: 'configuration',
      message: 'HTTP-довідник типів операцій ще не підключено.',
    });
  }

  async listVehicleCandidates(): Promise<readonly OrderVehicleCandidate[]> {
    throw new ApiError({
      code: 'ORDERS_HTTP_NOT_IMPLEMENTED',
      kind: 'configuration',
      message: 'HTTP-інтеграцію кандидатів бортів ще не підключено.',
    });
  }

  async getOrder(): Promise<OrderDetail> {
    throw new ApiError({
      code: 'ORDERS_HTTP_NOT_IMPLEMENTED',
      kind: 'configuration',
      message: 'HTTP-інтеграцію замовлень ще не підключено.',
    });
  }

  async listOrderHistory(): Promise<OrderHistoryEntry[]> {
    throw new ApiError({
      code: 'ORDERS_HTTP_NOT_IMPLEMENTED',
      kind: 'configuration',
      message: 'HTTP-інтеграцію історії замовлення ще не підключено.',
    });
  }

  async listOrderHistoryPage(): Promise<OrderHistoryPage> {
    throw new ApiError({
      code: 'ORDERS_HTTP_NOT_IMPLEMENTED',
      kind: 'configuration',
      message: 'HTTP-інтеграцію історії замовлення ще не підключено.',
    });
  }

  async reportInProgressProblem(): Promise<OrderDetail> {
    throw new ApiError({ code: 'ORDERS_HTTP_NOT_IMPLEMENTED', kind: 'configuration', message: 'HTTP-інтеграцію проблеми виконання ще не підключено.' });
  }

  async timeoutPendingUrgentAssignment(): Promise<OrderDetail> {
    throw new ApiError({ code: 'ORDERS_HTTP_NOT_IMPLEMENTED', kind: 'configuration', message: 'HTTP-інтеграцію очікування водія ще не підключено.' });
  }

  async updateOrder(): Promise<OrderDetail> {
    throw new ApiError({
      code: 'ORDERS_HTTP_NOT_IMPLEMENTED',
      kind: 'configuration',
      message: 'HTTP-інтеграцію редагування замовлень ще не підключено.',
    });
  }
}
