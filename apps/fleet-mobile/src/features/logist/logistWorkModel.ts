import type { OrderListItem, OrderStatus } from '@/services/orders/ordersModel';

import { getSynchronizedActiveAttentionReasons } from './logistAttentionModel.ts';

export type LogistWorkFilter = 'all' | 'active' | 'cancelled' | 'completed';

export const logistWorkFilterLabels: Record<LogistWorkFilter, string> = {
  all: 'Всі',
  active: 'Активні',
  completed: 'Завершені',
  cancelled: 'Скасовані',
};

/** Keep the same operational order in the chips and in the "all" work view. */
export const logistWorkFilterOrder: readonly LogistWorkFilter[] = [
  'all',
  'active',
  'completed',
  'cancelled',
];

export const getLogistWorkFilterCounts = ({
  pending,
  active,
  cancelled,
  completed,
}: {
  pending: readonly unknown[];
  active: readonly unknown[];
  cancelled: readonly unknown[];
  completed: readonly unknown[];
}): Record<LogistWorkFilter, number> => ({
  all: pending.length + active.length + cancelled.length + completed.length,
  active: pending.length + active.length,
  cancelled: cancelled.length,
  completed: completed.length,
});

export const isPendingUrgentWorkOrder = (order: Pick<OrderListItem, 'priority' | 'status' | 'assignment'>) =>
  order.priority === 'urgent' &&
  order.status === 'assigned' &&
  order.assignment?.status === 'pending_driver';

export const isAssignedWorkOrder = (
  order: Pick<OrderListItem, 'attentionReasons' | 'priority' | 'scheduledAt' | 'status' | 'assignment'>,
) => {
  if (order.status === 'in_progress') return true;
  if (
    order.status !== 'assigned'
    || !['scheduled', 'confirmed'].includes(order.assignment?.status ?? '')
  ) {
    return false;
  }

  return !getSynchronizedActiveAttentionReasons(order).some(
    (reason) => reason.code === 'order_changed' || reason.code === 'assignment_conflict',
  );
};

/** Only a missed pickup stays visible as an inline attention notice during execution. */
export const getWorkAttentionReason = (
  order: Pick<OrderListItem, 'assignment' | 'attentionReasons' | 'priority' | 'scheduledAt' | 'status'>,
) => getSynchronizedActiveAttentionReasons(order).find(
  (reason) => reason.code === 'pickup_overdue',
) ?? null;

export const getLogistWorkTerminalOrders = (
  orders: readonly OrderListItem[],
  filter: Exclude<LogistWorkFilter, 'all' | 'active'>,
) => orders
  .filter((order) => order.status === filter)
  .sort((left, right) => {
    const rightUpdatedAt = Date.parse(right.updatedAt ?? right.createdAt);
    const leftUpdatedAt = Date.parse(left.updatedAt ?? left.createdAt);
    return rightUpdatedAt - leftUpdatedAt || right.orderNumber.localeCompare(left.orderNumber);
  });

export const getLogistWorkStage = (
  order: Pick<OrderListItem, 'status' | 'assignment' | 'tripStage'>,
) => {
  if (order.status === 'in_progress') {
    if (order.tripStage === 'arrived_pickup') return 'Водій на місці подачі';
    if (order.tripStage === 'departed_to_destination') return 'В дорозі до призначення';
    return 'В дорозі до подачі';
  }
  if (order.status === 'completed') return 'Завершено';
  if (order.status === 'cancelled') return 'Скасовано';
  if (order.assignment?.status === 'scheduled') return 'Заплановано';
  if (order.assignment?.status === 'confirmed') return 'Підтверджено водієм';
  if (order.assignment?.status === 'pending_driver') return 'Очікує підтвердження';
  return 'Потребує нового призначення';
};

export const getWorkStatusLabel = (
  order: Pick<OrderListItem, 'status' | 'assignment'>,
) => getLogistWorkStage(order);

export const workOperationLabels: Record<OrderListItem['operationType'], string> = {
  cemetery_procession: 'Процесія на кладовище',
  cremation_transit: 'Транзит на кремацію',
  home_carry_out: 'Винос з дому',
  mortuary_pickup: 'Забір у морг',
};

export const workStatusLabels: Record<OrderStatus, string> = {
  assigned: 'Призначено',
  cancelled: 'Скасовано',
  completed: 'Завершено',
  created: 'Створено',
  in_progress: 'Виконується',
  waiting_logist: 'Очікує логіста',
};
