import type { DriverShift, FleetUser } from '@project-fleet/shared';

import type { OrderDetail, OrderTripStage } from '@/services/orders/ordersModel';

const tripStageLabels: Record<OrderTripStage, string> = {
  assigned: 'Призначено',
  arrived_pickup: 'На місці забору',
  completed: 'Завершено',
  departed_to_destination: 'Їде до пункту призначення',
  departed_to_pickup: 'Їде до місця забору',
  not_started: 'Ще не розпочато',
  pending_driver: 'Очікує підтвердження водія',
  rejected: 'Водій відмовив',
  reassignment: 'Потребує перепризначення',
};

export interface LogistAssignedBoardContext {
  boardIdentity: string;
  boardName: string;
  driverName: string;
  executionStage: string;
}

const getExecutionStage = (
  order: Pick<OrderDetail, 'assignment' | 'status' | 'tripStage'>,
) => {
  if (order.status === 'completed') {
    return tripStageLabels.completed;
  }
  if (order.status === 'cancelled') {
    return 'Скасовано';
  }
  if (
    order.assignment?.status === 'pending_driver'
    || order.tripStage === 'pending_driver'
  ) {
    return tripStageLabels.pending_driver;
  }
  if (order.status === 'in_progress' && order.tripStage) {
    return tripStageLabels[order.tripStage];
  }
  return tripStageLabels.not_started;
};

const getCurrentDriverName = (
  vehicleId: string,
  shifts: readonly DriverShift[],
  users: readonly FleetUser[],
) => {
  const activeShift = shifts.find(
    (shift) => shift.vehicleId === vehicleId && shift.status === 'active',
  );
  if (!activeShift) {
    return 'Немає активної зміни';
  }

  return users.find((user) => user.id === activeShift.driverId)?.fullName
    ?? 'Немає активної зміни';
};

export const buildLogistAssignedBoardContext = (
  order: Pick<
    OrderDetail,
    'activeVehicleShift' | 'assignedVehicle' | 'assignment' | 'completion' | 'status' | 'tripStage'
  >,
  shifts: readonly DriverShift[] = [],
  users: readonly FleetUser[] = [],
): LogistAssignedBoardContext | null => {
  if (order.status === 'completed') {
    // Historical execution must never follow the board's current shift or user.
    const completion = order.completion;
    return {
      boardIdentity: completion?.vehicle.plateNumber ?? 'Номер не збережено',
      boardName: completion?.vehicle.boardNumber ?? 'Дані борта не збережено',
      driverName: completion?.driver.name.trim() || 'Виконавця не збережено',
      executionStage: tripStageLabels.completed,
    };
  }
  const vehicle = order.assignedVehicle;
  if (!vehicle) {
    return null;
  }

  return {
    boardIdentity: vehicle.plateNumber ?? 'Номер не вказано',
    boardName: vehicle.boardNumber,
    driverName: order.activeVehicleShift?.driver.name
      ?? getCurrentDriverName(vehicle.id, shifts, users),
    executionStage: getExecutionStage(order),
  };
};
