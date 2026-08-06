import type { OrderAttentionReason } from '@/services/orders/ordersModel';

const isDriverConfirmationReason = (reason: OrderAttentionReason) =>
  reason.code === 'driver_confirmation_timeout'
  || reason.code === 'driver_rejected'
  || reason.summary.toLocaleLowerCase('uk-UA').includes('водій не підтвердив');

const attentionGroupKey = (reason: OrderAttentionReason) =>
  isDriverConfirmationReason(reason) ? 'driver_confirmation' : reason.code;

/** Return one latest unresolved attention reason per operational group for compact UI. */
export const getLatestActiveAttentionReasons = (
  reasons: readonly OrderAttentionReason[] | undefined,
) => {
  const latestByCode = new Map<string, OrderAttentionReason>();

  for (const reason of reasons ?? []) {
    if (reason.resolvedAt !== null) continue;
    const previous = latestByCode.get(attentionGroupKey(reason));
    if (!previous || Date.parse(reason.detectedAt) >= Date.parse(previous.detectedAt)) {
      latestByCode.set(attentionGroupKey(reason), reason);
    }
  }

  return [...latestByCode.values()].sort(
    (left, right) => Date.parse(right.detectedAt) - Date.parse(left.detectedAt),
  );
};
