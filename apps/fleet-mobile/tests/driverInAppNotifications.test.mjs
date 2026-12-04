import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getDriverInAppNotifications,
  getNextDriverTripReminderDelay,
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

const activeShift = (overrides = {}) => ({
  driverId: 'driver-1',
  endReason: null,
  endedAt: null,
  endedByUserId: null,
  id: 'shift-1',
  startedAt: '2026-08-20T08:00:00.000Z',
  status: 'active',
  vehicleId: 'vehicle-1',
  ...overrides,
});

test('driver receives a foreground notice with an in-place modal target when a new planned trip appears', () => {
  const nextTrip = trip({ assignmentId: 'assignment-1' });
  const notices = getDriverInAppNotifications(
    snapshot(),
    snapshot({ trips: [nextTrip] }),
    'driver-1',
  );

  assert.equal(notices.length, 1);
  assert.equal(notices[0].title, 'Новий плановий рейс');
  assert.equal(notices[0].priority, 'normal');
  assert.ok(notices[0].target.href.includes('tripId=trip-1'));
  assert.equal(notices[0].target.inPlaceDriverPlannedTripId, 'trip-1');
  assert.equal(notices[0].id, 'driver:planned-trip:trip-1:assignment-1');
});

test('driver does not receive a second new-planned notice when HTTP later adds DriverTrip identity', () => {
  const before = trip({ id: 'order-1', orderId: 'order-1' });
  const after = trip({ id: 'driver-trip-1', orderId: 'order-1' });

  assert.deepEqual(
    getDriverInAppNotifications(
      snapshot({ trips: [before] }),
      snapshot({ trips: [after] }),
      'driver-1',
    ),
    [],
  );
});

test('new-planned notification identity is stable when the same assignment time is normalized', () => {
  const firstProjection = trip({
    id: 'order-1',
    orderId: 'order-1',
    scheduledAt: '2026-08-20T12:00:00+00:00',
  });
  const canonicalProjection = trip({
    id: 'driver-trip-1',
    orderId: 'order-1',
    scheduledAt: '2026-08-20T12:00:00.000Z',
  });

  const firstNotice = getDriverInAppNotifications(
    snapshot(),
    snapshot({ trips: [firstProjection] }),
    'driver-1',
  )[0];
  const replayedNotice = getDriverInAppNotifications(
    snapshot(),
    snapshot({ trips: [canonicalProjection] }),
    'driver-1',
  )[0];

  assert.equal(firstNotice.id, 'driver:planned-trip:order-1');
  assert.equal(replayedNotice.id, firstNotice.id);
});

test('driver receives a new planned notice when the same order is reassigned', () => {
  const priorAssignment = trip({
    assignmentId: 'assignment-1',
    id: 'driver-trip-1',
    orderId: 'order-1',
    status: 'reassignment',
  });
  const nextAssignment = trip({
    assignmentId: 'assignment-2',
    id: 'driver-trip-2',
    orderId: 'order-1',
  });

  const notices = getDriverInAppNotifications(
    snapshot({ trips: [priorAssignment] }),
    snapshot({ trips: [nextAssignment] }),
    'driver-1',
  );

  assert.equal(notices.length, 1);
  assert.equal(notices[0].id, 'driver:planned-trip:order-1:assignment-2');
});

test('HTTP enrichment of an already assigned planned trip does not repeat its notice', () => {
  const before = trip({
    id: 'order-1',
    orderId: 'order-1',
  });
  const enriched = trip({
    assignmentId: 'assignment-1',
    id: 'driver-trip-1',
    orderId: 'order-1',
  });

  assert.deepEqual(
    getDriverInAppNotifications(
      snapshot({ trips: [before] }),
      snapshot({ trips: [enriched] }),
      'driver-1',
    ),
    [],
  );
});

test('a corrected active assignment projection does not repeat its planned notice', () => {
  const previous = trip({
    assignmentId: 'assignment-1',
    id: 'driver-trip-1',
    orderId: 'order-1',
  });
  const corrected = {
    ...previous,
    assignmentId: 'assignment-2',
  };

  assert.deepEqual(
    getDriverInAppNotifications(
      snapshot({ trips: [previous] }),
      snapshot({ trips: [corrected] }),
      'driver-1',
    ),
    [],
  );
});

test('simultaneous planned assignments keep separate in-place modal targets', () => {
  const notices = getDriverInAppNotifications(
    snapshot(),
    snapshot({
      trips: [
        trip({ assignmentId: 'assignment-1', id: 'trip-1' }),
        trip({ assignmentId: 'assignment-2', id: 'trip-2', orderNumber: 'PF-2026-000002' }),
      ],
    }),
    'driver-1',
  );

  assert.deepEqual(
    notices.map((notice) => ({ id: notice.id, target: notice.target.inPlaceDriverPlannedTripId })),
    [
      { id: 'driver:planned-trip:trip-1:assignment-1', target: 'trip-1' },
      { id: 'driver:planned-trip:trip-2:assignment-2', target: 'trip-2' },
    ],
  );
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

test('driver receives one combined notice when changed conditions create a schedule conflict', () => {
  const previousTrip = trip({ id: 'trip-1', orderNumber: 'PF-2026-000001', scheduledAt: '2026-08-20T12:00:00.000Z', scheduledEndAt: '2026-08-20T13:00:00.000Z' });
  const conflictingTrip = trip({ id: 'trip-2', orderNumber: 'PF-2026-000002', scheduledAt: '2026-08-20T13:30:00.000Z', scheduledEndAt: '2026-08-20T14:30:00.000Z' });
  const changedTrip = { ...previousTrip, scheduledAt: '2026-08-20T13:15:00.000Z', scheduledEndAt: '2026-08-20T14:15:00.000Z' };

  const notices = getDriverInAppNotifications(
    snapshot({ trips: [previousTrip, conflictingTrip] }),
    snapshot({ trips: [changedTrip, conflictingTrip] }),
    'driver-1',
  );

  assert.equal(notices.length, 1);
  assert.equal(notices[0].title, 'Зміни створили конфлікт графіка');
  assert.match(notices[0].message, /PF-2026-000001/);
  assert.match(notices[0].message, /PF-2026-000002/);
});

test('driver receives one trip reminder in the last hour before departure', () => {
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

test('driver receives the same reminder for an accepted urgent trip', () => {
  const upcomingTrip = trip({
    priority: 'urgent',
    scheduledAt: '2026-08-20T12:45:00.000Z',
  });
  const notices = getDriverInAppNotifications(
    snapshot({ trips: [upcomingTrip] }),
    snapshot({ trips: [upcomingTrip] }),
    'driver-1',
    new Date('2026-08-20T12:00:00.000Z'),
  );

  assert.equal(notices.length, 1);
  assert.equal(notices[0].title, 'Нагадування про рейс');
  assert.match(notices[0].message, /PF-2026-000001/);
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

test('driver reminder scheduler waits for the one-hour boundary and ignores overdue trips', () => {
  const now = new Date('2026-08-20T12:00:00.000Z');

  assert.equal(
    getNextDriverTripReminderDelay([
      trip({ scheduledAt: '2026-08-20T14:30:00.000Z' }),
      trip({ id: 'trip-2', priority: 'urgent', scheduledAt: '2026-08-20T14:00:00.000Z' }),
    ], now),
    3_600_000,
  );
  assert.equal(
    getNextDriverTripReminderDelay([
      trip({ scheduledAt: '2026-08-20T12:45:00.000Z' }),
    ], now),
    null,
  );
});

test('driver receives notices for a cancelled trip and externally ended shift', () => {
  const shift = activeShift();
  const notices = getDriverInAppNotifications(
    snapshot({ shifts: [shift], trips: [trip()] }),
    snapshot({
      shifts: [{ ...shift, endReason: 'logist_forced', endedAt: '2026-08-20T09:00:00.000Z', endedByUserId: 'logist-1', status: 'completed' }],
      trips: [trip({ status: 'cancelled' })],
    }),
    'driver-1',
  );

  assert.deepEqual(
    notices.map((notice) => notice.title),
    ['Замовлення скасовано', 'Зміну завершено'],
  );
  assert.equal(
    notices[0].message,
    'Замовлення PF-2026-000001 скасовано логістом.',
  );
  assert.ok(notices.every((notice) => notice.priority !== 'normal'));
});

test('driver is notified when an executing HTTP trip disappears while the same shift stays active', () => {
  const shift = activeShift();
  const executingTrip = trip({
    id: 'driver-trip-1',
    orderId: 'order-1',
    status: 'departed_to_destination',
  });

  const notices = getDriverInAppNotifications(
    snapshot({ shifts: [shift], trips: [executingTrip] }),
    snapshot({ shifts: [shift], trips: [] }),
    'driver-1',
  );

  assert.equal(notices.length, 1);
  assert.equal(notices[0].id, 'driver:trip-cancelled:order-1');
  assert.equal(notices[0].title, 'Призначення знято');
  assert.equal(
    notices[0].message,
    'Замовлення PF-2026-000001 знято з вашого борта.',
  );
});

test('disappearing executing trip is not called cancelled when its driver shift also ends', () => {
  const shift = activeShift();
  const completedShift = activeShift({
    endReason: 'breakdown',
    endedAt: '2026-08-20T09:00:00.000Z',
    status: 'completed',
  });

  const notices = getDriverInAppNotifications(
    snapshot({ shifts: [shift], trips: [trip({ status: 'departed_to_pickup' })] }),
    snapshot({ shifts: [completedShift], trips: [] }),
    'driver-1',
  );

  assert.deepEqual(
    notices.map((notice) => notice.title),
    ['Повідомлено про поломку борта'],
  );
});

test('accepted urgent assignment removal notifies once per assignment and suppresses legacy push', async () => {
  const { InAppNotificationQueue } = await import('../src/state/inAppNotificationQueue.ts');
  const queue = new InAppNotificationQueue();
  const shift = activeShift();
  const removed = (assignmentId) => getDriverInAppNotifications(
    snapshot({ shifts: [shift], trips: [trip({ priority: 'urgent', orderId: 'order-1', assignmentId })] }),
    snapshot({ shifts: [shift], trips: [] }),
    'driver-1',
  )[0];
  const first = removed('assignment-1');
  assert.equal(first.title, 'Призначення знято');
  assert.equal(queue.publish(first), true);
  assert.equal(queue.publish(first), false);
  assert.equal(queue.publish({ ...first, id: 'driver:trip-cancelled:order-1' }), false);
  assert.equal(queue.publish(removed('assignment-2')), true);
});
