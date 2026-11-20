import {
  resolveCreateOrderAttempt, type CreateOrderAttempt, type CreateOrderPayload,
} from '../../../../fleet-mobile/src/features/dispatcher/createOrderAttempt.ts';
import type { OrderDetail } from './domain';
import type { DispatcherCreateService } from './readOnlyOrders';

/** Same-payload retries share a key; concurrent clicks share one request. */
export function createOrderSubmission(service: DispatcherCreateService) {
  let attempt: CreateOrderAttempt | null = null;
  let pending: Promise<OrderDetail> | null = null;
  return (payload: CreateOrderPayload): Promise<OrderDetail> => {
    if (pending) return pending;
    attempt = resolveCreateOrderAttempt(attempt, payload);
    const input = { ...payload, idempotencyKey: attempt.idempotencyKey };
    pending = Promise.resolve().then(() => service.createOrder(input)).finally(() => { pending = null; });
    return pending;
  };
}
