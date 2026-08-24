import type {
  DriverShift,
  DriverTrip,
  DriverTripStatus,
  Vehicle,
} from '@project-fleet/shared';

const hiddenDriverStatuses = new Set<DriverTripStatus>([
  'rejected',
  'reassignment',
  'cancelled',
]);

const startedTripStatuses = new Set<DriverTripStatus>([
  'departed_to_pickup',
  'arrived_pickup',
  'departed_to_destination',
]);

export const getDriverTrips = (
  trips: DriverTrip[],
  currentShift: DriverShift | undefined,
) => {
  if (!currentShift) {
    return [];
  }

  return trips.filter(
    (trip) =>
      trip.vehicleId === currentShift.vehicleId &&
      !hiddenDriverStatuses.has(trip.status),
  );
};

export const getPendingUrgentTrip = (driverTrips: DriverTrip[]) =>
  driverTrips.find(
    (trip) => trip.priority === 'urgent' && trip.status === 'pending_driver',
  );

export const getCurrentTrip = (driverTrips: DriverTrip[]) => {
  const startedTrip = driverTrips.find((trip) =>
    startedTripStatuses.has(trip.status),
  );
  if (startedTrip) {
    return startedTrip;
  }

  return [...driverTrips]
    .filter((trip) => trip.status === 'assigned')
    .sort(
      (left, right) =>
        new Date(left.scheduledAt).getTime() -
        new Date(right.scheduledAt).getTime(),
    )[0];
};

export const getPlanTrips = (
  driverTrips: DriverTrip[],
  currentTrip: DriverTrip | undefined,
) =>
  driverTrips.filter(
    (trip) => trip.id !== currentTrip?.id && trip.status !== 'pending_driver',
  );

export type DriverPlanSectionKey = 'awaiting' | 'completed';

export interface DriverPlanSection {
  key: DriverPlanSectionKey;
  trips: DriverTrip[];
}

export const getPlanTripSections = (trips: DriverTrip[]): DriverPlanSection[] => {
  const sortedTrips = [...trips].sort(
    (left, right) =>
      new Date(left.scheduledAt).getTime() -
      new Date(right.scheduledAt).getTime(),
  );

  return [
    {
      key: 'awaiting' as const,
      trips: sortedTrips.filter((trip) => trip.status !== 'completed'),
    },
    {
      key: 'completed' as const,
      trips: sortedTrips.filter((trip) => trip.status === 'completed'),
    },
  ].filter((section) => section.trips.length > 0);
};

export const getShiftEndBlockingReason = (driverTrips: DriverTrip[]) => {
  const blockingTrip = driverTrips.find(
    (trip) =>
      trip.status === 'pending_driver' ||
      startedTripStatuses.has(trip.status) ||
      (trip.priority === 'urgent' && trip.status === 'assigned'),
  );

  if (!blockingTrip) {
    return null;
  }

  if (blockingTrip.status === 'pending_driver') {
    return `Спочатку прийміть або відхиліть терміновий рейс ${blockingTrip.orderNumber}.`;
  }

  if (startedTripStatuses.has(blockingTrip.status)) {
    return `Рейс ${blockingTrip.orderNumber} уже виконується. Завершіть його або зверніться до логіста.`;
  }

  return `Терміновий рейс ${blockingTrip.orderNumber} уже прийнято. Почніть і завершіть його або зверніться до логіста.`;
};

export const getOtherVehicles = (
  vehicles: Vehicle[],
  lastVehicleId: string | null | undefined,
) => vehicles.filter((vehicle) => vehicle.id !== lastVehicleId);

export const isVehicleAvailable = (
  vehicle: Vehicle,
  activeShifts: DriverShift[],
  driverId?: string,
) =>
  vehicle.operationalStatus === 'ready' &&
  (!vehicle.assignedDriverId || vehicle.assignedDriverId === driverId) &&
  !activeShifts.some(
    (shift) => shift.status === 'active' && shift.vehicleId === vehicle.id,
  );
