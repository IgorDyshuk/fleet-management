import type { OrderListItem } from '@/services/orders/ordersModel';

export type LogistQueueAttentionReason =
  | 'overdue'
  | 'scheduled_soon';

export interface LogistQueueAttentionItem {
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
  | 'urgent'
  | 'planned';

const SCHEDULED_SOON_WINDOW_MS = 2 * 60 * 60 * 1_000;

const isWaitingForLogist = (order: OrderListItem) =>
  order.status === 'created' || order.status === 'waiting_logist';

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

    if (order.priority === 'urgent') {
      urgent.push({ ...order });
      continue;
    }

    const scheduledAt = Date.parse(order.scheduledAt);
    if (scheduledAt <= now) {
      attention.push({ order: { ...order }, reason: 'overdue' });
      continue;
    }
    if (scheduledAt <= now + SCHEDULED_SOON_WINDOW_MS) {
      attention.push({ order: { ...order }, reason: 'scheduled_soon' });
      continue;
    }

    planned.push({ ...order });
  }

  attention.sort((left, right) => byScheduledAt(left.order, right.order));
  urgent.sort(byCreatedAt);
  planned.sort(byScheduledAt);

  return { attention, planned, urgent };
};

export const getLogistQueueCount = (groups: LogistQueueGroups) =>
  groups.attention.length + groups.urgent.length + groups.planned.length;

export const filterLogistQueueGroups = (
  groups: LogistQueueGroups,
  filter: LogistQueueFilter,
): LogistQueueGroups => ({
  attention: filter === 'all' || filter === 'attention' ? groups.attention : [],
  urgent: filter === 'all' || filter === 'urgent' ? groups.urgent : [],
  planned: filter === 'all' || filter === 'planned' ? groups.planned : [],
});
