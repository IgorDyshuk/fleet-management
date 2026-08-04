import type { OrderDetail } from '@/services/orders/ordersModel';

type AssignmentResultOrder = Pick<
  OrderDetail,
  'assignedVehicle' | 'assignment' | 'priority' | 'status'
>;

/** Only a completed planned board assignment can show the success result. */
export const isSuccessfulPlannedAssignment = (
  order: AssignmentResultOrder,
) =>
  order.priority === 'planned' &&
  order.status === 'assigned' &&
  order.assignment?.status === 'scheduled' &&
  order.assignedVehicle !== null &&
  order.assignedVehicle !== undefined;
