import type { OrderListItem, OrderStatus } from '../../services/orders/ordersModel.ts';

export type DispatcherStatusFilter =
  | 'all'
  | 'waiting'
  | 'assigned'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

const isTerminalStatus = (status: OrderStatus) =>
  status === 'completed' || status === 'cancelled';

const matchesFilter = (order: OrderListItem, filter: DispatcherStatusFilter) => {
  if (filter === 'all') {
    return true;
  }
  if (filter === 'waiting') {
    return order.status === 'created' || order.status === 'waiting_logist';
  }
  return order.status === filter;
};

export const isOrderOverdue = (order: OrderListItem, now = Date.now()) =>
  order.priority === 'planned' &&
  !isTerminalStatus(order.status) &&
  new Date(order.scheduledAt).getTime() < now;

export const filterAndSortOrders = (
  orders: readonly OrderListItem[],
  filter: DispatcherStatusFilter,
  query: string,
): OrderListItem[] => {
  const normalizedQuery = query.trim().toLocaleLowerCase('uk-UA');

  return orders
    .filter((order) => matchesFilter(order, filter))
    .filter((order) => {
      if (!normalizedQuery) {
        return true;
      }

      return [
        order.orderNumber,
        order.pickupAddress,
        order.destinationAddress,
        order.customerName,
      ].some((field) => field?.toLocaleLowerCase('uk-UA').includes(normalizedQuery));
    })
    .sort(
      (left, right) =>
        new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
    );
};
