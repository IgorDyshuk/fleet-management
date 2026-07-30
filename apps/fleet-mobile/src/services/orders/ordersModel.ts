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

export interface OrdersService {
  listOrders(): Promise<OrderListItem[]>;
}

/**
 * HTTP mode must not silently fall back to local demo orders. This adapter
 * keeps that boundary explicit until the backend order contract exists.
 */
export class UnsupportedOrdersService implements OrdersService {
  async listOrders(): Promise<OrderListItem[]> {
    throw new ApiError({
      code: 'ORDERS_HTTP_NOT_IMPLEMENTED',
      kind: 'configuration',
      message: 'HTTP-інтеграцію замовлень ще не підключено.',
    });
  }
}
