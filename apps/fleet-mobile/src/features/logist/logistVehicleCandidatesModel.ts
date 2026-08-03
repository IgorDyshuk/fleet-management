import type { DriverShift, FleetUser, Vehicle } from '@project-fleet/shared';

import type { OrderListItem } from '@/services/orders/ordersModel';

export type LogistVehicleCandidateAvailability =
  | 'available'
  | 'warning'
  | 'unavailable';

export interface LogistVehicleCandidate {
  activeShift: DriverShift | null;
  availability: LogistVehicleCandidateAvailability;
  currentDriver: FleetUser | null;
  currentOrder: OrderListItem | null;
  nextOrder: OrderListItem | null;
  reason: string | null;
  vehicle: Vehicle;
  windowLabel: string;
}

const activeOrderStatuses = new Set(['assigned', 'in_progress']);

const sortBySchedule = (left: OrderListItem, right: OrderListItem) =>
  new Date(left.scheduledAt).getTime() - new Date(right.scheduledAt).getTime();

export const buildLogistVehicleCandidates = ({
  order,
  orders,
  shifts,
  users,
  vehicles,
}: {
  order: OrderListItem;
  orders: readonly OrderListItem[];
  shifts: readonly DriverShift[];
  users: readonly FleetUser[];
  vehicles: readonly Vehicle[];
}): LogistVehicleCandidate[] => {
  const targetTime = new Date(order.scheduledAt).getTime();

  return vehicles
    .map((vehicle) => {
      const activeShift = shifts.find(
        (shift) => shift.vehicleId === vehicle.id && shift.status === 'active',
      ) ?? null;
      const currentDriver = activeShift
        ? users.find((user) => user.id === activeShift.driverId) ?? null
        : null;
      const vehicleOrders = orders
        .filter(
          (candidate) =>
            candidate.id !== order.id &&
            candidate.assignedVehicle?.id === vehicle.id &&
            activeOrderStatuses.has(candidate.status),
        )
        .sort(sortBySchedule);
      const currentOrder = vehicleOrders.find(
        (candidate) => candidate.status === 'in_progress',
      ) ?? null;
      const nextOrder = vehicleOrders.find(
        (candidate) => new Date(candidate.scheduledAt).getTime() >= targetTime,
      ) ?? null;

      if (vehicle.operationalStatus !== 'ready') {
        return {
          activeShift,
          availability: 'unavailable' as const,
          currentDriver,
          currentOrder,
          nextOrder,
          reason: `Технічний стан: ${vehicle.operationalStatus === 'repair' ? 'ремонт' : vehicle.operationalStatus === 'sanitation' ? 'обробка' : 'неактивний'}`,
          vehicle,
          windowLabel: 'Недоступний',
        };
      }

      if (order.serviceClass === 'vip' && !vehicle.supportsXl) {
        return {
          activeShift,
          availability: 'unavailable' as const,
          currentDriver,
          currentOrder,
          nextOrder,
          reason: 'Борт не відповідає класу VIP',
          vehicle,
          windowLabel: 'Недоступний для цього класу',
        };
      }

      if (order.priority === 'urgent' && !currentDriver) {
        return {
          activeShift,
          availability: 'unavailable' as const,
          currentDriver,
          currentOrder,
          nextOrder,
          reason: 'Немає активного водія для термінового замовлення',
          vehicle,
          windowLabel: 'Потрібна активна зміна',
        };
      }

      if (currentOrder || nextOrder) {
        return {
          activeShift,
          availability: 'warning' as const,
          currentDriver,
          currentOrder,
          nextOrder,
          reason: 'Потрібно перевірити, чи вистачає часу між замовленнями',
          vehicle,
          windowLabel: currentOrder
            ? 'Після поточного замовлення'
            : `Вільний до ${formatTime(nextOrder!.scheduledAt)}`,
        };
      }

      return {
        activeShift,
        availability: 'available' as const,
        currentDriver,
        currentOrder,
        nextOrder,
        reason: null,
        vehicle,
        windowLabel: 'Вільний для призначення',
      };
    })
    .sort((left, right) => availabilityRank[left.availability] - availabilityRank[right.availability]);
};

const availabilityRank: Record<LogistVehicleCandidateAvailability, number> = {
  available: 0,
  warning: 1,
  unavailable: 2,
};

const formatTime = (value: string) =>
  new Intl.DateTimeFormat('uk-UA', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Kyiv',
  }).format(new Date(value));
