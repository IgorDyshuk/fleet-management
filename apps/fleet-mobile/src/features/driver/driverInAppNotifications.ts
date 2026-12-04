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
const acceptedTripStatuses = new Set<DriverTrip['status']>([
  'assigned',
  'departed_to_pickup',
  'arrived_pickup',
  'departed_to_destination',
]);
const TRIP_REMINDER_LEAD_MS = 60 * 60 * 1_000;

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

const plannedTripTarget = (notificationId: string, trip: DriverTrip) => ({
  ...tripTarget(notificationId, trip),
  inPlaceDriverPlannedTripId: trip.id,
});

const driverTarget = (notificationId: string, tab: DriverNotificationTab) => ({
  accessibilityLabel: 'Відкрити робоче місце водія',
  href: makeDriverHref(notificationId, undefined, tab),
});

// Some HTTP projections start with the order id and later include the
// DriverTrip id for the very same work item. Notification identity must remain
// stable across that transport enrichment, otherwise one assignment appears
// to the driver as two new planned trips.
const tripIdentity = (trip: DriverTrip) => trip.orderId ?? trip.id;

// One order can be returned to the queue and later receive a different board
// assignment. It is a new planned-trip event even though the order identity is
// intentionally stable across HTTP projection enrichment.
const plannedAssignmentIdentity = (trip: DriverTrip) =>
  trip.assignmentId ? `${tripIdentity(trip)}:${trip.assignmentId}` : tripIdentity(trip);

const closedAssignmentStatuses = new Set<DriverTrip['status']>([
  'cancelled',
  'reassignment',
  'rejected',
]);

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

const tripEndAt = (trip: DriverTrip) => trip.scheduledEndAt ?? trip.scheduledAt;

const tripsOverlap = (left: DriverTrip, right: DriverTrip) => {
  const leftStart = Date.parse(left.scheduledAt);
  const leftEnd = Date.parse(tripEndAt(left));
  const rightStart = Date.parse(right.scheduledAt);
  const rightEnd = Date.parse(tripEndAt(right));
  return [leftStart, leftEnd, rightStart, rightEnd].every(Number.isFinite)
    && leftStart < rightEnd
    && rightStart < leftEnd;
};

const conflictingTrip = (trip: DriverTrip, trips: readonly DriverTrip[]) => trips
  .filter((candidate) =>
    tripIdentity(candidate) !== tripIdentity(trip)
    && candidate.vehicleId === trip.vehicleId
    && activeTripStatuses.has(candidate.status)
    && tripsOverlap(trip, candidate))
  .sort((left, right) => left.scheduledAt.localeCompare(right.scheduledAt))[0] ?? null;

const isTripReminderDue = (trip: DriverTrip, now: Date) => {
  const scheduledAt = Date.parse(trip.scheduledAt);
  if (!Number.isFinite(scheduledAt)) {
    return false;
  }
  const untilTrip = scheduledAt - now.getTime();
  return untilTrip > 0 && untilTrip <= TRIP_REMINDER_LEAD_MS;
};

/**
 * Returns when the next foreground reminder must be checked. This keeps the
 * driver reminder tied to the clock rather than to an unrelated order update.
 */
export const getNextDriverTripReminderDelay = (
  trips: readonly DriverTrip[],
  now = new Date(),
) => {
  const nowMs = now.getTime();
  const delays = trips.flatMap((trip) => {
    if (trip.status !== 'assigned') {
      return [];
    }
    const scheduledAt = Date.parse(trip.scheduledAt);
    if (!Number.isFinite(scheduledAt)) {
      return [];
    }
    const delay = scheduledAt - TRIP_REMINDER_LEAD_MS - nowMs;
    return delay > 0 ? [delay] : [];
  });

  return delays.length > 0 ? Math.min(...delays) : null;
};

const tripById = (trips: readonly DriverTrip[]) =>
  new Map(trips.map((trip) => [tripIdentity(trip), trip]));

const shiftById = (shifts: readonly DriverShift[]) =>
  new Map(shifts.map((shift) => [shift.id, shift]));

const cancelledTripNotification = (trip: DriverTrip, removed = false): InAppNotification => {
  const legacyId = `driver:trip-cancelled:${tripIdentity(trip)}`;
  const id = trip.assignmentId ? `${legacyId}:${trip.assignmentId}` : legacyId;
  return {
    id,
    deduplicationAliases: [legacyId],
    message: removed
      ? `Замовлення ${trip.orderNumber} знято з вашого борта.`
      : `Замовлення ${trip.orderNumber} скасовано логістом.`,
    priority: 'high',
    role: 'driver',
    target: driverTarget(id, 'trips'),
    title: removed ? 'Призначення знято' : 'Замовлення скасовано',
  };
};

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
  const nextTrips = tripById(next.trips);

  for (const nextTrip of next.trips) {
    const stableTripId = tripIdentity(nextTrip);
    const previousTrip = previousTrips.get(stableTripId);

    const isNewPlannedAssignment = nextTrip.priority === 'planned'
      && nextTrip.status === 'assigned'
      && (
        !previousTrip
        || (
          closedAssignmentStatuses.has(previousTrip.status)
          &&
          nextTrip.assignmentId != null
          && nextTrip.assignmentId !== previousTrip.assignmentId
        )
      );

    if (isNewPlannedAssignment) {
      // One assignment is one notification. A rerender of that assignment
      // keeps its identity, while a real re-assignment gets a new banner.
      const id = `driver:planned-trip:${plannedAssignmentIdentity(nextTrip)}`;
      notifications.push({
        id,
        message: `На ваш борт призначено плановий рейс ${nextTrip.orderNumber}.`,
        priority: 'normal',
        role: 'driver',
        target: plannedTripTarget(id, nextTrip),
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
      const conflict = conflictingTrip(nextTrip, next.trips);
      const id = conflict
        ? `driver:trip-conditions-conflict:${stableTripId}:${tripIdentity(conflict)}:${conditionFingerprint(nextTrip)}`
        : `driver:trip-conditions:${stableTripId}:${conditionFingerprint(nextTrip)}`;
      notifications.push({
        id,
        message: conflict
          ? `Диспетчер змінив умови замовлення ${nextTrip.orderNumber}. Тепер воно конфліктує із замовленням ${conflict.orderNumber}.`
          : `Умови рейсу ${nextTrip.orderNumber} змінено. Перевірте актуальні дані.`,
        priority: 'high',
        role: 'driver',
        target: tripTarget(id, nextTrip),
        title: conflict ? 'Зміни створили конфлікт графіка' : 'Змінено умови рейсу',
      });
    }

    if (
      previousTrip.status !== 'cancelled'
      && nextTrip.status === 'cancelled'
    ) {
      notifications.push(cancelledTripNotification(nextTrip));
    }

    if (
      nextTrip.status === 'assigned'
      && isTripReminderDue(nextTrip, now)
    ) {
      const id = `driver:trip-reminder:${stableTripId}:${nextTrip.scheduledAt}`;
      notifications.push({
        id,
        message: `До рейсу ${nextTrip.orderNumber} залишилася одна година або менше.`,
        priority: 'normal',
        role: 'driver',
        target: tripTarget(id, nextTrip),
        title: 'Нагадування про рейс',
      });
    }
  }

  // Closed assignments disappear from the role-safe HTTP plan. Their absence
  // does not distinguish cancellation from reassignment. Notify for accepted
  // work while the same shift remains active; an ended shift owns its notice.
  const nextActiveShiftIds = new Set(next.shifts
    .filter((shift) => shift.driverId === driverId && shift.status === 'active')
    .map((shift) => shift.id));
  const sameShiftRemainsActive = previous.shifts.some((shift) =>
    shift.driverId === driverId
    && shift.status === 'active'
    && nextActiveShiftIds.has(shift.id));

  if (sameShiftRemainsActive) {
    for (const previousTrip of previous.trips) {
      if (
        acceptedTripStatuses.has(previousTrip.status)
        && !nextTrips.has(tripIdentity(previousTrip))
      ) {
        notifications.push(cancelledTripNotification(previousTrip, true));
      }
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
