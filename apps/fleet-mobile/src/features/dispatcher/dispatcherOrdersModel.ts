import type { OrderListItem, OrderStatus } from '../../services/orders/ordersModel.ts';

export type DispatcherStatusFilter =
  | 'all'
  | 'waiting'
  | 'assigned'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export const dispatcherStatusLabels: Record<OrderStatus, string> = {
  assigned: 'Виконавців призначено',
  cancelled: 'Скасовано',
  completed: 'Завершено',
  created: 'Очікує логіста',
  in_progress: 'Виконується',
  waiting_logist: 'Очікує логіста',
};

export const isPendingDriverOrder = (
  order: Pick<OrderListItem, 'assignment' | 'status' | 'tripStage'>,
) =>
  order.status === 'assigned'
  && (
    order.assignment?.status === 'pending_driver'
    || order.tripStage === 'pending_driver'
  );

export const getDispatcherStatusLabel = (
  order: Pick<OrderListItem, 'assignment' | 'status' | 'tripStage'>,
) =>
  isPendingDriverOrder(order)
    ? 'Очікує відповіді водія'
    : dispatcherStatusLabels[order.status];

export const getDispatcherAssignmentContext = (
  order: Pick<
    OrderListItem,
    'activeVehicleShift' | 'assignedVehicle' | 'assignment' | 'status' | 'tripStage'
  >,
) => {
  if (!order.assignedVehicle) return null;
  const driverLabel = isPendingDriverOrder(order)
    ? 'Очікує відповіді водія'
    : order.activeVehicleShift?.driver.name ?? 'Водій ще не на зміні';
  return `${order.assignedVehicle.boardNumber} · ${driverLabel}`;
};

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
