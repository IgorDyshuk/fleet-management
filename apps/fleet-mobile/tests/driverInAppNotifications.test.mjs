import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getDriverInAppNotifications,
} from '../src/features/driver/driverInAppNotifications.ts';

const trip = (overrides = {}) => ({
  completedAt: null,
  customerName: 'Ірина Бондаренко',
  customerPhone: '+380671234567',
  destinationAddress: 'Київський крематорій',
  dispatcherComment: 'Зателефонувати за 10 хвилин.',
  id: 'trip-1',
  operationName: 'Забір у морг',
  orderNumber: 'PF-2026-000001',
  pickupAddress: 'вул. Велика Васильківська, 102',
  priority: 'planned',
  rejectionComment: null,
  rejectionReason: null,
  scheduledAt: '2026-08-20T12:00:00.000Z',
  serviceClass: 'standard',
  status: 'assigned',
  vehicleId: 'vehicle-1',
  ...overrides,
});

const snapshot = (overrides = {}) => ({
  shifts: [],
  trips: [],
  users: [],
  vehicles: [],
  ...overrides,
});

test('driver receives a foreground notice when a new planned trip appears', () => {
  const nextTrip = trip();
  const notices = getDriverInAppNotifications(
    snapshot(),
    snapshot({ trips: [nextTrip] }),
    'driver-1',
  );

  assert.equal(notices.length, 1);
  assert.equal(notices[0].title, 'Новий плановий рейс');
  assert.equal(notices[0].priority, 'normal');
  assert.ok(notices[0].target.href.includes('tripId=trip-1'));
});

test('new urgent trip stays owned by the driver urgent modal, not the notification banner', () => {
  const notices = getDriverInAppNotifications(
    snapshot(),
    snapshot({ trips: [trip({ priority: 'urgent', status: 'pending_driver' })] }),
    'driver-1',
  );

  assert.deepEqual(notices, []);
});

test('driver receives a high-priority notice when the working conditions change', () => {
  const previousTrip = trip();
  const nextTrip = trip({ scheduledAt: '2026-08-20T13:00:00.000Z' });
  const notices = getDriverInAppNotifications(
    snapshot({ trips: [previousTrip] }),
    snapshot({ trips: [nextTrip] }),
    'driver-1',
  );

  assert.equal(notices.length, 1);
  assert.equal(notices[0].title, 'Змінено умови рейсу');
  assert.equal(notices[0].priority, 'high');
});

test('driver receives one planned-trip reminder in the last hour before departure', () => {
  const upcomingTrip = trip({ scheduledAt: '2026-08-20T12:45:00.000Z' });
  const notices = getDriverInAppNotifications(
    snapshot({ trips: [upcomingTrip] }),
    snapshot({ trips: [upcomingTrip] }),
    'driver-1',
    new Date('2026-08-20T12:00:00.000Z'),
  );

  assert.equal(notices.length, 1);
  assert.equal(notices[0].title, 'Нагадування про рейс');
  assert.equal(notices[0].priority, 'normal');
  assert.ok(notices[0].target.href.includes('tripId=trip-1'));
});

test('planned-trip reminder is not sent before the one-hour window or after departure', () => {
  const upcomingTrip = trip({ scheduledAt: '2026-08-20T13:01:00.000Z' });
  const beforeWindow = getDriverInAppNotifications(
    snapshot({ trips: [upcomingTrip] }),
    snapshot({ trips: [upcomingTrip] }),
    'driver-1',
    new Date('2026-08-20T12:00:00.000Z'),
  );
  const afterDeparture = getDriverInAppNotifications(
    snapshot({ trips: [upcomingTrip] }),
    snapshot({ trips: [upcomingTrip] }),
    'driver-1',
    new Date('2026-08-20T14:00:00.000Z'),
  );

  assert.deepEqual(beforeWindow, []);
  assert.deepEqual(afterDeparture, []);
});

test('driver receives notices for a cancelled trip and externally ended shift', () => {
  const activeShift = {
    driverId: 'driver-1',
    endReason: null,
    endedAt: null,
    endedByUserId: null,
    id: 'shift-1',
    startedAt: '2026-08-20T08:00:00.000Z',
    status: 'active',
    vehicleId: 'vehicle-1',
  };
  const notices = getDriverInAppNotifications(
    snapshot({ shifts: [activeShift], trips: [trip()] }),
    snapshot({
      shifts: [{ ...activeShift, endReason: 'logist_forced', endedAt: '2026-08-20T09:00:00.000Z', endedByUserId: 'logist-1', status: 'completed' }],
      trips: [trip({ status: 'cancelled' })],
    }),
    'driver-1',
  );

  assert.deepEqual(
    notices.map((notice) => notice.title),
    ['Рейс скасовано', 'Зміну завершено'],
  );
  assert.ok(notices.every((notice) => notice.priority !== 'normal'));
});
