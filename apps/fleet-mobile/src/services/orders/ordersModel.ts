import { ApiError } from '@project-fleet/api-client';

export type OrderPriority = 'urgent' | 'planned';
export type OrderServiceClass = 'standard' | 'vip';
export type OrderOperationType =
  | 'mortuary_pickup'
  | 'home_carry_out'
  | 'cemetery_procession'
  | 'cremation_transit';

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

export interface OrderListItem {
  createdAt: string;
  customerName: string | null;
  destinationAddress: string;
  id: string;
  operationType: OrderOperationType;
  pickupAddress: string;
  priority: OrderPriority;
  scheduledAt: string;
  serviceClass: OrderServiceClass;
  status: OrderStatus;
  orderNumber: string;
}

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
  operationType: OrderOperationType;
  pickupAddress: string;
  priority: OrderPriority;
  scheduledAt: string;
  serviceClass: OrderServiceClass;
}

export type OrderHistoryActorRole = 'dispatcher' | 'logist' | 'system';

export interface OrderHistoryActor {
  id: string;
  name: string;
  role: OrderHistoryActorRole;
}

export type OrderHistoryEventType =
  | 'created'
  | 'updated'
  | 'corrected'
  | 'status_changed';

export type OrderHistoryField =
  | 'clientPriceMinor'
  | 'customerName'
  | 'customerPhone'
  | 'deceasedWeightKg'
  | 'destinationAddress'
  | 'dispatcherComment'
  | 'operationType'
  | 'pickupAddress'
  | 'priority'
  | 'scheduledAt'
  | 'serviceClass'
  | 'status';

export type OrderHistoryValue = number | string | null;

export interface OrderHistoryChange {
  after: OrderHistoryValue;
  before: OrderHistoryValue;
  field: OrderHistoryField;
}

export interface OrderHistoryEntry {
  actor: OrderHistoryActor;
  changes: OrderHistoryChange[];
  id: string;
  occurredAt: string;
  orderId: string;
  reason: string | null;
  summary: string;
  /** Order status at the time of this immutable audit record. */
  statusAtChange: OrderStatus;
  type: OrderHistoryEventType;
  /** Version immediately before the change; creation has no prior version. */
  versionBefore: number | null;
  /** Version produced by the change. Kept alongside `version` during migration. */
  versionAfter: number;
  version: number;
}

/** Dispatcher-owned data. Executor payments and company margin never belong here. */
export interface UpdateOrderInput {
  clientPriceMinor: number;
  correctionReason?: string | null;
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

export interface OrdersService {
  createOrder(input: CreateOrderInput): Promise<OrderDetail>;
  listOrders(): Promise<OrderListItem[]>;
  getOrder(orderId: string): Promise<OrderDetail>;
  listOrderHistory(orderId: string): Promise<OrderHistoryEntry[]>;
  updateOrder(orderId: string, input: UpdateOrderInput): Promise<OrderDetail>;
}

/**
 * HTTP mode must not silently fall back to local demo orders. This adapter
 * keeps that boundary explicit until the backend order contract exists.
 */
export class UnsupportedOrdersService implements OrdersService {
  async createOrder(): Promise<OrderDetail> {
    throw new ApiError({
      code: 'ORDERS_HTTP_NOT_IMPLEMENTED',
      kind: 'configuration',
      message: 'HTTP-інтеграцію замовлень ще не підключено.',
    });
  }

  async listOrders(): Promise<OrderListItem[]> {
    throw new ApiError({
      code: 'ORDERS_HTTP_NOT_IMPLEMENTED',
      kind: 'configuration',
      message: 'HTTP-інтеграцію замовлень ще не підключено.',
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

  async updateOrder(): Promise<OrderDetail> {
    throw new ApiError({
      code: 'ORDERS_HTTP_NOT_IMPLEMENTED',
      kind: 'configuration',
      message: 'HTTP-інтеграцію редагування замовлень ще не підключено.',
    });
  }
}
