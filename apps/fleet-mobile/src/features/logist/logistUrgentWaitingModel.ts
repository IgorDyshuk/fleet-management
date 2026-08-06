import type { OrderDetail } from '@/services/orders/ordersModel';

export const isPendingUrgentAssignment = (
  order: Pick<OrderDetail, 'assignedVehicle' | 'assignment' | 'priority' | 'status'>,
) => order.priority === 'urgent'
  && order.status === 'assigned'
  && order.assignment?.status === 'pending_driver'
  && order.assignment.confirmationExpiresAt !== null
  && order.assignedVehicle !== null
  && order.assignedVehicle !== undefined;

export const getUrgentWaitingSeconds = (deadline: string, now = Date.now()) =>
  Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000));

export const formatUrgentWaitingCountdown = (seconds: number) => {
  const bounded = Math.max(0, seconds);
  return `${String(Math.floor(bounded / 60)).padStart(2, '0')}:${String(bounded % 60).padStart(2, '0')}`;
};
