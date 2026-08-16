import type { DriverShift, FleetUser, Vehicle } from '@project-fleet/shared';

import type { VehicleDto } from '../admin/adminVehiclesModel.ts';
import type { OrderListItem } from '@/services/orders/ordersModel';

import { workOperationLabels } from './logistWorkModel.ts';

export type LogistResourceStatusTone =
  | 'danger'
  | 'info'
  | 'muted'
  | 'success'
  | 'warning';

export interface LogistVehicleResourceItem {
  classLabel: 'Стандартний' | 'VIP';
  currentOrder: OrderListItem | null;
  driver: FleetUser | null;
  freeWindow: string;
  id: string;
  isRepair: boolean;
  model: string;
  operationalLabel: string;
  statusTone: LogistResourceStatusTone;
  shift: DriverShift | null;
  upcomingOrders: readonly OrderListItem[];
  vehicle: Vehicle;
}

export interface LogistResourcesSummary {
  activeShifts: number;
  freeVehicles: number;
  repairVehicles: number;
}

export type LogistResourceSectionKey = 'free' | 'working' | 'broken';

export interface LogistResourceSection {
  key: LogistResourceSectionKey;
  items: readonly LogistVehicleResourceItem[];
}

const isAssignedToVehicle = (order: OrderListItem, vehicleId: string) =>
  order.assignment?.vehicleId === vehicleId || order.assignedVehicle?.id === vehicleId;

const isTerminalOrder = (order: OrderListItem) =>
  order.status === 'completed' || order.status === 'cancelled';

const orderTimestamp = (order: OrderListItem) => {
  const timestamp = Date.parse(order.scheduledAt);
  return Number.isNaN(timestamp) ? Number.MAX_SAFE_INTEGER : timestamp;
};

const sortBySchedule = (left: OrderListItem, right: OrderListItem) =>
  orderTimestamp(left) - orderTimestamp(right) || left.orderNumber.localeCompare(right.orderNumber);

const getCurrentOrderPriority = (order: OrderListItem) => {
  if (order.status === 'in_progress') return 0;
  if (
    order.tripStage === 'departed_to_pickup'
    || order.tripStage === 'arrived_pickup'
    || order.tripStage === 'departed_to_destination'
  ) {
    return 1;
  }
  return null;
};

const getDateParts = (value: Date) => {
  const parts = new Intl.DateTimeFormat('uk-UA', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'Europe/Kyiv',
    year: 'numeric',
  }).formatToParts(value);
  return ['year', 'month', 'day']
    .map((type) => parts.find((part) => part.type === type)?.value ?? '')
    .join('-');
};

export const formatLogistResourceTime = (value: string) =>
  new Intl.DateTimeFormat('uk-UA', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Kyiv',
  }).format(new Date(value));

export const formatLogistResourceSchedule = (value: string, now = new Date()) => {
  const date = new Date(value);
  const today = getDateParts(now);
  const tomorrow = getDateParts(new Date(now.getTime() + 24 * 60 * 60_000));
  const dateParts = getDateParts(date);
  const time = formatLogistResourceTime(value);

  if (dateParts === today) return `Сьогодні ${time}`;
  if (dateParts === tomorrow) return `Завтра ${time}`;

  const dateLabel = new Intl.DateTimeFormat('uk-UA', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Europe/Kyiv',
  }).format(date).replace('.', '');
  return `${dateLabel} ${time}`;
};

const getFreeWindow = ({
  currentOrder,
  hasActiveShift,
  upcomingOrders,
  now,
}: {
  currentOrder: OrderListItem | null;
  hasActiveShift: boolean;
  upcomingOrders: readonly OrderListItem[];
  now: Date;
}) => {
  if (currentOrder?.scheduledEndAt) {
    return `Сьогодні з ${formatLogistResourceTime(currentOrder.scheduledEndAt)}`;
  }
  if (!currentOrder && upcomingOrders[0]) {
    return `До ${formatLogistResourceSchedule(upcomingOrders[0].scheduledAt, now)}`;
  }
  if (hasActiveShift) return 'Після поточного рейсу';
  return 'Вільний зараз';
};

const getOperationalPresentation = ({
  currentOrder,
  vehicle,
}: {
  currentOrder: OrderListItem | null;
  vehicle: Vehicle;
}): Pick<LogistVehicleResourceItem, 'isRepair' | 'operationalLabel' | 'statusTone'> => {
  if (vehicle.operationalStatus === 'repair') {
    return { isRepair: true, operationalLabel: 'На ремонті', statusTone: 'danger' };
  }
  if (vehicle.operationalStatus === 'sanitation') {
    return { isRepair: false, operationalLabel: 'Обробка', statusTone: 'warning' };
  }
  if (vehicle.operationalStatus === 'inactive') {
    return { isRepair: false, operationalLabel: 'Неактивний', statusTone: 'muted' };
  }
  if (currentOrder?.tripStage === 'arrived_pickup') {
    return { isRepair: false, operationalLabel: 'На подачі', statusTone: 'info' };
  }
  if (currentOrder?.tripStage === 'departed_to_destination') {
    return { isRepair: false, operationalLabel: 'До призначення', statusTone: 'info' };
  }
  if (currentOrder) {
    return { isRepair: false, operationalLabel: 'До подачі', statusTone: 'info' };
  }
  return { isRepair: false, operationalLabel: 'Вільний', statusTone: 'success' };
};

export const getLogistResourcesSummary = (
  items: readonly LogistVehicleResourceItem[],
): LogistResourcesSummary => ({
  activeShifts: items.filter((item) => item.shift && !item.isRepair).length,
  freeVehicles: items.filter((item) => !item.shift && item.statusTone === 'success').length,
  repairVehicles: items.filter((item) => item.isRepair).length,
});

/**
 * Groups resource cards into the stable order used by the resources screen.
 * Technical unavailability has priority over an order so a board cannot be
 * shown as both working and broken at the same time.
 */
export const getLogistResourceSections = (
  items: readonly LogistVehicleResourceItem[],
): LogistResourceSection[] => {
  const sections: Record<LogistResourceSectionKey, LogistVehicleResourceItem[]> = {
    free: [],
    working: [],
    broken: [],
  };

  items.forEach((item) => {
    if (
      item.isRepair
      || item.statusTone === 'danger'
      || item.statusTone === 'warning'
      || item.statusTone === 'muted'
    ) {
      sections.broken.push(item);
    } else if (item.currentOrder) {
      sections.working.push(item);
    } else {
      sections.free.push(item);
    }
  });

  return (['free', 'working', 'broken'] as const).map((key) => ({
    key,
    items: sections[key],
  }));
};

/**
 * Read-only composition for the logist resources list. Vehicle ownership stays
 * primary: the active driver is resolved through the active shift, while future
 * orders remain visible even when that shift is absent.
 */
export const createLogistVehicleResourceItems = ({
  now = new Date(),
  orders,
  shifts,
  users,
  vehicles,
}: {
  now?: Date;
  orders: readonly OrderListItem[];
  shifts: readonly DriverShift[];
  users: readonly FleetUser[];
  vehicles: readonly Vehicle[];
}): LogistVehicleResourceItem[] => {
  const activeShiftsByVehicleId = new Map(
    shifts.filter((shift) => shift.status === 'active').map((shift) => [shift.vehicleId, shift]),
  );
  const usersById = new Map(users.map((user) => [user.id, user]));

  return vehicles.map((vehicle) => {
    const vehicleOrders = orders
      .filter((order) => !isTerminalOrder(order) && isAssignedToVehicle(order, vehicle.id))
      .sort(sortBySchedule);
    const currentOrder = vehicleOrders
      .map((order) => ({ order, priority: getCurrentOrderPriority(order) }))
      .filter((candidate): candidate is { order: OrderListItem; priority: number } => candidate.priority !== null)
      .sort((left, right) => left.priority - right.priority || sortBySchedule(left.order, right.order))[0]
      ?.order ?? null;
    const upcomingOrders = vehicleOrders.filter((order) => order.id !== currentOrder?.id);
    const shift = activeShiftsByVehicleId.get(vehicle.id) ?? null;
    const presentation = getOperationalPresentation({
      currentOrder,
      vehicle,
    });
    const orderForLabel = currentOrder ?? upcomingOrders[0] ?? null;

    return {
      classLabel: orderForLabel?.serviceClass === 'vip' || (!vehicle.supportsStandard && vehicle.supportsXl)
        ? 'VIP'
        : 'Стандартний',
      currentOrder,
      driver: shift ? usersById.get(shift.driverId) ?? null : null,
      freeWindow: presentation.isRepair
        ? 'Немає даних'
        : getFreeWindow({
            currentOrder,
            hasActiveShift: Boolean(shift),
            now,
            upcomingOrders,
          }),
      id: vehicle.id,
      isRepair: presentation.isRepair,
      model: orderForLabel?.assignedVehicle?.model ?? vehicle.model,
      operationalLabel: presentation.operationalLabel,
      shift,
      statusTone: presentation.statusTone,
      upcomingOrders,
      vehicle,
    };
  });
};

/**
 * HTTP exposes the logist fleet as management vehicle projections rather than
 * the driver-only FleetProvider snapshot.  Adapt that projection here so the
 * resource screen preserves exactly the same board-first presentation in both
 * runtimes: a driver is visible only through the vehicle's active shift.
 */
export const createLogistVehicleResourceItemsFromAdminVehicles = ({
  now,
  orders,
  vehicles,
}: {
  now?: Date;
  orders: readonly OrderListItem[];
  vehicles: readonly VehicleDto[];
}) => {
  const fleetVehicles: Vehicle[] = vehicles.map((vehicle) => ({
    assignedDriverId: vehicle.assignedDriver?.id ?? null,
    boardNumber: vehicle.name,
    id: vehicle.id,
    model: vehicle.name,
    operationalStatus:
      vehicle.status === 'maintenance'
        ? 'repair'
        : vehicle.status === 'inactive'
          ? 'inactive'
          : 'ready',
    plateNumber: vehicle.registrationNumber,
    supportsStandard: vehicle.serviceClass === 'standard',
    supportsXl: vehicle.serviceClass === 'vip',
  }));
  const shifts: DriverShift[] = vehicles.flatMap((vehicle) => {
    if (!vehicle.activeShift || !vehicle.assignedDriver) return [];
    return [{
      driverId: vehicle.assignedDriver.id,
      endedAt: null,
      endedByUserId: null,
      endReason: null,
      id: vehicle.activeShift.id,
      startedAt: vehicle.activeShift.startedAt,
      status: 'active',
      vehicleId: vehicle.id,
    }];
  });
  const users: FleetUser[] = vehicles.flatMap((vehicle) => {
    if (!vehicle.activeShift || !vehicle.assignedDriver) return [];
    return [{
      fullName: vehicle.assignedDriver.fullName,
      id: vehicle.assignedDriver.id,
      isActive: true,
      lastVehicleId: vehicle.id,
      role: 'driver',
    }];
  });

  return createLogistVehicleResourceItems({
    now,
    orders,
    shifts,
    users,
    vehicles: fleetVehicles,
  });
};

export const getLogistResourceOperationLabel = (order: OrderListItem) =>
  workOperationLabels[order.operationType];
