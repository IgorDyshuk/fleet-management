import type { CreateOrderInput } from '@/services/orders/ordersModel';

export type CreateOrderPayload = Omit<CreateOrderInput, 'idempotencyKey'>;

export interface CreateOrderAttempt {
  fingerprint: string;
  idempotencyKey: string;
}

const fingerprintCreateOrder = (input: CreateOrderPayload) => JSON.stringify([
  input.clientPriceMinor,
  input.customerName,
  input.customerPhone,
  input.deceasedWeightKg,
  input.destinationAddress,
  input.dispatcherComment ?? null,
  input.operationType,
  input.pickupAddress,
  input.priority,
  input.scheduledAt,
  input.serviceClass,
]);

export const createOrderIdempotencyKey = () =>
  `mobile-orders-create-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

export const resolveCreateOrderAttempt = (
  current: CreateOrderAttempt | null,
  input: CreateOrderPayload,
  createKey: () => string = createOrderIdempotencyKey,
): CreateOrderAttempt => {
  const fingerprint = fingerprintCreateOrder(input);
  if (current?.fingerprint === fingerprint) return current;
  return { fingerprint, idempotencyKey: createKey() };
};
