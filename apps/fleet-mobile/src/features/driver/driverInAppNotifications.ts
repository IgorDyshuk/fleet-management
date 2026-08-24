import type { DriverShift, DriverTrip } from '@project-fleet/shared';

import type { FleetSnapshot } from '@/services/fleet/types';
import type { InAppNotification } from '@/state/inAppNotificationQueue';

const activeTripStatuses = new Set<DriverTrip['status']>([
  'assigned',
  'departed_to_pickup',
  'arrived_pickup',
  'departed_to_destination',
  'pending_driver',
]);
const PLANNED_TRIP_REMINDER_LEAD_MS = 60 * 60 * 1_000;

type DriverNotificationTab = 'shift' | 'trips';

const makeDriverHref = (
  notificationId: string,
  tripId?: string,
  tab: DriverNotificationTab = 'trips',
) => {
  const params = new URLSearchParams({ notificationId, tab });
  if (tripId) {
    params.set('tripId', tripId);
  }
  return `/(app)/driver?${params.toString()}`;
};

const tripTarget = (notificationId: string, trip: DriverTrip) => ({
  accessibilityLabel: `Відкрити рейс ${trip.orderNumber}`,
  href: makeDriverHref(notificationId, trip.id),
});

const driverTarget = (notificationId: string, tab: DriverNotificationTab) => ({
  accessibilityLabel: 'Відкрити робоче місце водія',
  href: makeDriverHref(notificationId, undefined, tab),
});

const conditionFingerprint = (trip: DriverTrip) => [
  trip.scheduledAt,
  trip.scheduledEndAt ?? '',
  trip.pickupAddress,
  trip.destinationAddress,
  trip.operationName,
  trip.serviceClass,
  trip.dispatcherComment,
].join('|');

const conditionsChanged = (previous: DriverTrip, next: DriverTrip) =>
  conditionFingerprint(previous) !== conditionFingerprint(next);

const isPlannedTripReminderDue = (trip: DriverTrip, now: Date) => {
  const scheduledAt = Date.parse(trip.scheduledAt);
  if (!Number.isFinite(scheduledAt)) {
    return false;
  }
  const untilTrip = scheduledAt - now.getTime();
  return untilTrip > 0 && untilTrip <= PLANNED_TRIP_REMINDER_LEAD_MS;
};

const tripById = (trips: readonly DriverTrip[]) =>
  new Map(trips.map((trip) => [trip.id, trip]));

const shiftById = (shifts: readonly DriverShift[]) =>
  new Map(shifts.map((shift) => [shift.id, shift]));

/**
 * Converts a newly received driver projection into foreground messages. A
 * pending urgent trip deliberately has no notification here: DriverScreen
 * opens its blocking offer modal instead.
 */
export const getDriverInAppNotifications = (
  previous: FleetSnapshot,
  next: FleetSnapshot,
  driverId: string,
  now = new Date(),
): InAppNotification[] => {
  const notifications: InAppNotification[] = [];
  const previousTrips = tripById(previous.trips);

  for (const nextTrip of next.trips) {
    const previousTrip = previousTrips.get(nextTrip.id);

    if (
      !previousTrip
      && nextTrip.priority === 'planned'
      && nextTrip.status === 'assigned'
    ) {
      const id = `driver:planned-trip:${nextTrip.id}:${nextTrip.scheduledAt}`;
      notifications.push({
        id,
        message: `На ваш борт призначено плановий рейс ${nextTrip.orderNumber}.`,
        priority: 'normal',
        role: 'driver',
        target: tripTarget(id, nextTrip),
        title: 'Новий плановий рейс',
      });
      continue;
    }

    if (!previousTrip) {
      continue;
    }

    if (
      activeTripStatuses.has(nextTrip.status)
      && conditionsChanged(previousTrip, nextTrip)
    ) {
      const id = `driver:trip-conditions:${nextTrip.id}:${conditionFingerprint(nextTrip)}`;
      notifications.push({
        id,
        message: `Умови рейсу ${nextTrip.orderNumber} змінено. Перевірте актуальні дані.`,
        priority: 'high',
        role: 'driver',
        target: tripTarget(id, nextTrip),
        title: 'Змінено умови рейсу',
      });
    }

    if (
      previousTrip.status !== 'cancelled'
      && nextTrip.status === 'cancelled'
    ) {
      const id = `driver:trip-cancelled:${nextTrip.id}`;
      notifications.push({
        id,
        message: `Рейс ${nextTrip.orderNumber} скасовано.`,
        priority: 'high',
        role: 'driver',
        target: driverTarget(id, 'trips'),
        title: 'Рейс скасовано',
      });
    }

    if (
      nextTrip.priority === 'planned'
      && nextTrip.status === 'assigned'
      && isPlannedTripReminderDue(nextTrip, now)
    ) {
      const id = `driver:planned-trip-reminder:${nextTrip.id}:${nextTrip.scheduledAt}`;
      notifications.push({
        id,
        message: `До планового рейсу ${nextTrip.orderNumber} залишилася одна година або менше.`,
        priority: 'normal',
        role: 'driver',
        target: tripTarget(id, nextTrip),
        title: 'Нагадування про рейс',
      });
    }
  }

  const previousShifts = shiftById(previous.shifts);
  for (const nextShift of next.shifts) {
    const previousShift = previousShifts.get(nextShift.id);
    if (
      nextShift.driverId !== driverId
      || previousShift?.status !== 'active'
      || nextShift.status !== 'completed'
      || !nextShift.endReason
    ) {
      continue;
    }

    if (nextShift.endReason === 'logist_forced') {
      const id = `driver:shift-force-ended:${nextShift.id}`;
      notifications.push({
        id,
        message: 'Логіст примусово завершив вашу зміну.',
        priority: 'critical',
        role: 'driver',
        target: driverTarget(id, 'shift'),
        title: 'Зміну завершено',
      });
    }

    if (nextShift.endReason === 'breakdown') {
      const id = `driver:shift-breakdown:${nextShift.id}`;
      notifications.push({
        id,
        message: 'Борт передано в ремонт, а незавершені рейси повернуто логісту.',
        priority: 'critical',
        role: 'driver',
        target: driverTarget(id, 'shift'),
        title: 'Повідомлено про поломку борта',
      });
    }
  }

  return notifications;
};
