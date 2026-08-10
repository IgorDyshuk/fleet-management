import type {
  OrderAttentionReason,
  OrderAttentionReasonCode,
  OrderListItem,
} from '@/services/orders/ordersModel';
import {
  getPrimaryActiveAttentionReason,
  isDriverConfirmationReason,
} from './logistAttentionModel.ts';

export type LogistQueueAttentionReason =
  | 'overdue'
  | 'scheduled_soon'
  | 'driver_not_confirmed'
  | OrderAttentionReasonCode;

export interface LogistQueueAttentionItem {
  attentionReason?: OrderAttentionReason;
  order: OrderListItem;
  reason: LogistQueueAttentionReason;
}

export interface LogistQueueGroups {
  attention: LogistQueueAttentionItem[];
  planned: OrderListItem[];
  urgent: OrderListItem[];
}

export type LogistQueueFilter =
  | 'all'
  | 'attention'
  | 'driver_not_confirmed'
  | 'urgent'
  | 'planned';

const SCHEDULED_SOON_WINDOW_MS = 2 * 60 * 60 * 1_000;

const isWaitingForLogist = (order: OrderListItem) =>
  order.status === 'created' || order.status === 'waiting_logist';

const queueReasonForAttentionCode = (
  code: OrderAttentionReasonCode,
): LogistQueueAttentionReason => isDriverConfirmationReason({ code })
  ? 'driver_not_confirmed'
  : code === 'pickup_overdue'
    ? 'overdue'
    : code === 'pickup_soon'
      ? 'scheduled_soon'
      : code;

const getDerivedAttentionReason = (
  reason: 'overdue' | 'scheduled_soon',
  detectedAt = new Date().toISOString(),
): LogistQueueAttentionItem['attentionReason'] => ({
  code: reason === 'overdue' ? 'pickup_overdue' : 'pickup_soon',
  detectedAt,
  details: null,
  resolvedAt: null,
  resolvedBy: null,
  source: 'system',
  summary: reason === 'overdue' ? 'Час подачі вже минув' : 'Скоро час подачі',
});

const matchesQuery = (order: OrderListItem, query: string) => {
  const normalizedQuery = query.trim().toLocaleLowerCase('uk-UA');
  if (!normalizedQuery) {
    return true;
  }

  return [
    order.orderNumber,
    order.pickupAddress,
    order.destinationAddress,
    order.customerName,
  ].some((value) =>
    value?.toLocaleLowerCase('uk-UA').includes(normalizedQuery),
  );
};

const byScheduledAt = (left: OrderListItem, right: OrderListItem) =>
  Date.parse(left.scheduledAt) - Date.parse(right.scheduledAt) ||
  left.orderNumber.localeCompare(right.orderNumber);

const byCreatedAt = (left: OrderListItem, right: OrderListItem) =>
  Date.parse(left.createdAt) - Date.parse(right.createdAt) ||
  left.orderNumber.localeCompare(right.orderNumber);

export const groupLogistQueueOrders = (
  orders: readonly OrderListItem[],
  query = '',
  now = Date.now(),
): LogistQueueGroups => {
  const attention: LogistQueueAttentionItem[] = [];
  const urgent: OrderListItem[] = [];
  const planned: OrderListItem[] = [];

  for (const order of orders) {
    if (!isWaitingForLogist(order) || !matchesQuery(order, query)) {
      continue;
    }

    const attentionReason = getLogistQueueAttentionReason(order, now);
    if (attentionReason) {
      attention.push({
        attentionReason,
        order: { ...order },
        reason: queueReasonForAttentionCode(attentionReason.code),
      });
      continue;
    }

    if (order.priority === 'urgent') {
      urgent.push({ ...order });
      continue;
    }

    const scheduledAt = Date.parse(order.scheduledAt);
    if (scheduledAt <= now) {
      attention.push({
        attentionReason: getDerivedAttentionReason('overdue', new Date(now).toISOString()),
        order: { ...order },
        reason: 'overdue',
      });
      continue;
    }
    if (scheduledAt <= now + SCHEDULED_SOON_WINDOW_MS) {
      attention.push({
        attentionReason: getDerivedAttentionReason('scheduled_soon', new Date(now).toISOString()),
        order: { ...order },
        reason: 'scheduled_soon',
      });
      continue;
    }

    planned.push({ ...order });
  }

  attention.sort((left, right) => byScheduledAt(left.order, right.order));
  urgent.sort(byCreatedAt);
  planned.sort(byScheduledAt);

  return { attention, planned, urgent };
};

/**
 * Returns the same operational attention reason used by the logist queue.
 * Explicit unresolved reasons are also exposed for assigned/in-progress
 * orders so management cards can show the same short problem badge.
 */
export const getLogistQueueAttentionReason = (
  order: OrderListItem,
  now = Date.now(),
): OrderAttentionReason | null => {
  const activeAttentionReason = getPrimaryActiveAttentionReason(order.attentionReasons);
  if (activeAttentionReason) {
    return activeAttentionReason;
  }

  if (!isWaitingForLogist(order) || order.priority === 'urgent') {
    return null;
  }

  const scheduledAt = Date.parse(order.scheduledAt);
  if (scheduledAt <= now) {
    return getDerivedAttentionReason('overdue', new Date(now).toISOString()) ?? null;
  }
  if (scheduledAt <= now + SCHEDULED_SOON_WINDOW_MS) {
    return getDerivedAttentionReason('scheduled_soon', new Date(now).toISOString()) ?? null;
  }

  return null;
};

export const getLogistQueueCount = (groups: LogistQueueGroups) =>
  groups.attention.length + groups.urgent.length + groups.planned.length;

export const filterLogistQueueGroups = (
  groups: LogistQueueGroups,
  filter: LogistQueueFilter,
): LogistQueueGroups => ({
  attention: filter === 'all' || filter === 'attention'
    ? groups.attention
    : filter === 'driver_not_confirmed'
      ? groups.attention.filter((item) => item.reason === 'driver_not_confirmed')
      : [],
  urgent: filter === 'all' || filter === 'urgent' ? groups.urgent : [],
  planned: filter === 'all' || filter === 'planned' ? groups.planned : [],
});
