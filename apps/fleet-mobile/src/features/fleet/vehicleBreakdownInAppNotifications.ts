import type { FleetUser } from '@project-fleet/shared';

import type { VehicleDto } from '@/features/admin/adminVehiclesModel';
import type { InAppNotification } from '@/state/inAppNotificationQueue';

type SupportedRole = Extract<FleetUser['role'], 'admin' | 'logist'>;

export interface AffectedBreakdownOrder {
  id: string;
  orderNumber: string;
}

export const vehicleBreakdownNotificationId = (vehicle: Pick<VehicleDto, 'id' | 'version'>) =>
  `vehicle-breakdown:${vehicle.id}:v${vehicle.version}`;

export const vehicleBreakdownAggregationKey = (vehicleId: string) =>
  `vehicle-breakdown:${vehicleId}`;

const vehicleLabel = (vehicle: VehicleDto) => [
  vehicle.name.trim(),
  vehicle.registrationNumber.trim(),
].filter(Boolean).join(' · ') || 'Борт';

const targetFor = (
  role: SupportedRole,
  vehicle: VehicleDto,
  notificationId: string,
  affectedOrderIds: readonly string[],
): InAppNotification['target'] => {
  const query = `notificationId=${encodeURIComponent(notificationId)}`;
  if (role === 'admin') {
    return {
      accessibilityLabel: 'Відкрити борт адміністратора',
      href: `/(app)/admin/vehicles/${vehicle.id}?${query}`,
    };
  }
  if (affectedOrderIds.length === 1) {
    return {
      accessibilityLabel: 'Відкрити замовлення логіста',
      href: `/(app)/logist/orders/${affectedOrderIds[0]}?${query}`,
    };
  }
  if (affectedOrderIds.length === 0) {
    return {
      accessibilityLabel: 'Відкрити борт у ресурсах логіста',
      href: `/(app)/logist/resources/${vehicle.id}?${query}`,
    };
  }
  return {
    accessibilityLabel: 'Відкрити чергу логіста',
    href: `/(app)/logist?tab=queue&${query}`,
  };
};

/**
 * HTTP fallback for the backend event `vehicle_breakdown_affected_orders`.
 * It deliberately announces only a newly entered maintenance state; the first
 * loaded vehicle list is a baseline and must never replay old repairs.
 */
export const getVehicleBreakdownFallbackNotifications = ({
  affectedOrdersByVehicle = new Map<string, readonly AffectedBreakdownOrder[]>(),
  nextVehicles,
  previousVehicles,
  role,
}: {
  affectedOrdersByVehicle?: ReadonlyMap<string, readonly AffectedBreakdownOrder[]>;
  nextVehicles: readonly VehicleDto[];
  previousVehicles: ReadonlyMap<string, Pick<VehicleDto, 'status' | 'version'>>;
  role: SupportedRole;
}): InAppNotification[] => nextVehicles.flatMap((vehicle) => {
  const previous = previousVehicles.get(vehicle.id);
  const enteredMaintenance = previous
    && previous.status !== 'maintenance'
    && vehicle.status === 'maintenance';
  if (!enteredMaintenance) return [];

  const id = vehicleBreakdownNotificationId(vehicle);
  const affectedOrders = affectedOrdersByVehicle.get(vehicle.id) ?? [];
  const affectedOrderIds = affectedOrders.map((order) => order.id);
  const affectedOrderCount = affectedOrderIds.length;
  const orderWord = affectedOrderCount === 1 ? 'замовлення' : 'замовлень';
  const label = vehicleLabel(vehicle);
  return [{
    aggregation: {
      affectedOrderCount,
      affectedOrderIds,
      vehicleVersion: vehicle.version,
      key: vehicleBreakdownAggregationKey(vehicle.id),
    },
    id,
    message: affectedOrderCount > 0
      ? role === 'admin'
        ? `Поломка борта ${label} вплинула на ${affectedOrderCount} ${orderWord}.`
        : affectedOrderCount === 1
          ? `Борт ${label} став недоступним: замовлення ${affectedOrders[0].orderNumber} потребує перепризначення.`
          : `Борт ${label} став недоступним: затронуто ${affectedOrderCount} ${orderWord}, потрібне перепризначення.`
      : `Борт ${label} передано в ремонт. Активних замовлень не було.`,
    priority: 'critical' as const,
    presentationPriority: 'primary' as const,
    role,
    target: targetFor(role, vehicle, id, affectedOrderIds),
    title: role === 'admin' ? 'Поломка борта' : 'Борт недоступний',
  }];
});
