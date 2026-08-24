import type { FleetUser } from '@project-fleet/shared';

import type { VehicleDto } from '@/features/admin/adminVehiclesModel';
import type { InAppNotification } from '@/state/inAppNotificationQueue';

type SupportedRole = Extract<FleetUser['role'], 'admin' | 'logist'>;

export const vehicleBreakdownNotificationId = (vehicle: Pick<VehicleDto, 'id' | 'version'>) =>
  `vehicle-breakdown:${vehicle.id}:v${vehicle.version}`;

const targetFor = (
  role: SupportedRole,
  vehicle: VehicleDto,
  notificationId: string,
): InAppNotification['target'] => {
  const query = `notificationId=${encodeURIComponent(notificationId)}`;
  if (role === 'admin') {
    return {
      accessibilityLabel: 'Відкрити борт адміністратора',
      href: `/(app)/admin/vehicles/${vehicle.id}?${query}`,
    };
  }
  return {
    accessibilityLabel: 'Відкрити ресурси логіста',
    href: `/(app)/logist?tab=resources&${query}`,
  };
};

/**
 * HTTP fallback for the backend event `vehicle_breakdown_affected_orders`.
 * It deliberately announces only a newly entered maintenance state; the first
 * loaded vehicle list is a baseline and must never replay old repairs.
 */
export const getVehicleBreakdownFallbackNotifications = ({
  activeAssignedVehicleIds = new Set<string>(),
  nextVehicles,
  previousVehicles,
  role,
}: {
  activeAssignedVehicleIds?: ReadonlySet<string>;
  nextVehicles: readonly VehicleDto[];
  previousVehicles: ReadonlyMap<string, Pick<VehicleDto, 'status' | 'version'>>;
  role: SupportedRole;
}): InAppNotification[] => nextVehicles.flatMap((vehicle) => {
  const previous = previousVehicles.get(vehicle.id);
  const enteredMaintenance = previous
    && previous.status !== 'maintenance'
    && vehicle.status === 'maintenance';
  // Logist already receives a grouped order-level incident when an assigned
  // order is affected. This fallback fills only the previously invisible
  // zero-order case.
  if (!enteredMaintenance || (role === 'logist' && activeAssignedVehicleIds.has(vehicle.id))) {
    return [];
  }

  const id = vehicleBreakdownNotificationId(vehicle);
  return [{
    id,
    message: `Борт ${vehicle.registrationNumber} передано в ремонт. Активних замовлень не було.`,
    priority: 'critical' as const,
    role,
    target: targetFor(role, vehicle, id),
    title: 'Поломка борта',
  }];
});
