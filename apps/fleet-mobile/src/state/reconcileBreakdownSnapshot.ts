import type { DriverBootstrapState } from '@project-fleet/api-client';
import type { DriverShift } from '@project-fleet/shared';

/**
 * Applies only the facts confirmed by the finished breakdown command when a
 * follow-up snapshot cannot be fetched. The next successful refresh remains
 * the source of truth for every other fleet entity.
 */
export const reconcileBreakdownSnapshot = (
  snapshot: DriverBootstrapState,
  completedShift: DriverShift,
): DriverBootstrapState => ({
  ...snapshot,
  shifts: [
    ...snapshot.shifts.filter((shift) => shift.id !== completedShift.id),
    completedShift,
  ],
  vehicles: snapshot.vehicles.map((vehicle) =>
    vehicle.id === completedShift.vehicleId
      ? { ...vehicle, operationalStatus: 'repair' }
      : vehicle,
  ),
});
