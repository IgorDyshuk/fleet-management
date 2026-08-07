import type {
  OrderAttentionReason,
  OrderDetail,
} from '@/services/orders/ordersModel';

const responseAttentionCodes = new Set<OrderAttentionReason['code']>([
  'driver_rejected',
  'driver_confirmation_timeout',
  'manual_attention',
  'resource_unavailable',
]);

export const getLatestUrgentResponseReason = (order: Pick<OrderDetail, 'attentionReasons'>) =>
  [...(order.attentionReasons ?? [])]
    .filter((reason) => reason.resolvedAt === null && responseAttentionCodes.has(reason.code))
    .sort((left, right) => Date.parse(right.detectedAt) - Date.parse(left.detectedAt))[0] ?? null;

export const isUrgentResponseOrder = (
  order: Pick<OrderDetail, 'attentionReasons' | 'priority' | 'status'>,
) => order.priority === 'urgent'
  && order.status === 'waiting_logist'
  && Boolean(getLatestUrgentResponseReason(order));
