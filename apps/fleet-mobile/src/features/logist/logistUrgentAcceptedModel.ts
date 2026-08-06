import type { OrderDetail } from '@/services/orders/ordersModel';

export const isConfirmedUrgentAssignment = (
  order: Pick<OrderDetail, 'assignedVehicle' | 'assignment' | 'priority' | 'status'>,
) => order.priority === 'urgent'
  && order.status === 'assigned'
  && order.assignment?.status === 'confirmed'
  && order.assignedVehicle !== null
  && order.assignedVehicle !== undefined;
