import type { AdminUserListItem } from '../admin/adminUsersModel';
import type { VehicleDto } from '../admin/adminVehiclesModel';

export type LogistDriverSectionKey = 'on_shift' | 'off_shift';

export interface LogistDriverResourceItem {
  user: AdminUserListItem;
  vehicle: VehicleDto | null;
}

export interface LogistDriversSummary {
  offShift: number;
  onShift: number;
}

export interface LogistDriverSection {
  items: LogistDriverResourceItem[];
  key: LogistDriverSectionKey;
}

const isDriverOnShift = (item: LogistDriverResourceItem) =>
  item.user.status === 'on_shift';

export function createLogistDriverResourceItems({
  users,
  vehicles,
}: {
  users: readonly AdminUserListItem[];
  vehicles: readonly VehicleDto[];
}): LogistDriverResourceItem[] {
  const vehicleByDriverId = new Map<string, VehicleDto>();

  vehicles.forEach((vehicle) => {
    const driverId = vehicle.assignedDriver?.id.trim();
    if (vehicle.activeShift && driverId && !vehicleByDriverId.has(driverId)) {
      vehicleByDriverId.set(driverId, vehicle);
    }
  });

  const seenDriverIds = new Set<string>();

  return users.flatMap((user) => {
    if (user.role !== 'driver' || seenDriverIds.has(user.id)) {
      return [];
    }

    seenDriverIds.add(user.id);
    return [{ user, vehicle: vehicleByDriverId.get(user.id) ?? null }];
  });
}

export function getLogistDriversSummary(
  items: readonly LogistDriverResourceItem[],
): LogistDriversSummary {
  const onShift = items.filter(isDriverOnShift).length;

  return {
    offShift: items.length - onShift,
    onShift,
  };
}

export function getLogistDriverSections(
  items: readonly LogistDriverResourceItem[],
): LogistDriverSection[] {
  return [
    {
      items: items.filter(isDriverOnShift),
      key: 'on_shift',
    },
    {
      items: items.filter((item) => !isDriverOnShift(item)),
      key: 'off_shift',
    },
  ];
}
