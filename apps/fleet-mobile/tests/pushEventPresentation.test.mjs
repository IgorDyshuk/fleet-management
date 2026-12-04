import assert from 'node:assert/strict';
import test from 'node:test';

import { presentPushEvent } from '../src/services/push/pushEventPresentation.ts';

const event = (kind, resources = []) => ({
  eventId: `event-${kind}`,
  notification: { groupKey: null, kind, priority: 'critical' },
  occurredAt: '2026-08-21T12:00:00.000Z',
  resources,
  schemaVersion: 1,
  type: 'vehicle.status_changed',
});

test('admin receives only the approved aggregated vehicle-breakdown foreground alert', () => {
  const breakdown = presentPushEvent('admin', event(
    'vehicle_breakdown_affected_orders',
    [
      { id: 'vehicle-1', type: 'vehicle', version: 4 },
      { id: 'order-1', type: 'order', version: 7 },
      { id: 'order-2', type: 'order', version: 6 },
    ],
  ));

  assert.equal(breakdown?.title, 'Поломка борта');
  assert.match(breakdown?.message ?? '', /2 замовлень/);
  assert.match(breakdown?.target.href ?? '', /admin\/vehicles\/vehicle-1/);
  assert.equal(breakdown?.id, 'vehicle-breakdown:vehicle-1:v4');
  assert.equal(breakdown?.aggregation?.authoritative, true);
  assert.equal(breakdown?.aggregation?.affectedOrderCount, 2);
  assert.deepEqual(breakdown?.aggregation?.affectedOrderIds, ['order-1', 'order-2']);
  assert.equal(breakdown?.presentationPriority, 'primary');
  assert.equal(
    presentPushEvent('admin', event('driver_rejected')),
    null,
  );
});

test('admin still receives a breakdown when no orders were affected', () => {
  const breakdown = presentPushEvent('admin', event(
    'vehicle_breakdown_affected_orders',
    [{ id: 'vehicle-1', type: 'vehicle', version: 4 }],
  ));

  assert.match(breakdown?.message ?? '', /Активних замовлень не було/);
  assert.equal(breakdown?.id, 'vehicle-breakdown:vehicle-1:v4');
});

test('logist can present the zero-order breakdown event without an order projection', () => {
  const breakdown = presentPushEvent('logist', event(
    'vehicle_breakdown_affected_orders',
    [{ id: 'vehicle-1', type: 'vehicle', version: 4 }],
  ));

  assert.equal(breakdown?.title, 'Борт недоступний');
  assert.match(breakdown?.target.href ?? '', /logist\/resources\/vehicle-1/);
});

test('aggregate breakdown opens its only order for logist and dispatcher', () => {
  const breakdownEvent = event(
    'vehicle_breakdown_affected_orders',
    [
      { id: 'vehicle-1', type: 'vehicle', version: 4 },
      { id: 'order-1', type: 'order', version: 7 },
    ],
  );

  const orderNumbersById = new Map([['order-1', 'PF-2026-000001']]);
  const logist = presentPushEvent('logist', breakdownEvent, { orderNumbersById });
  const dispatcher = presentPushEvent('dispatcher', breakdownEvent, { orderNumbersById });

  assert.match(logist?.message ?? '', /PF-2026-000001/);
  assert.match(logist?.target.href ?? '', /logist\/orders\/order-1/);
  assert.match(dispatcher?.message ?? '', /PF-2026-000001/);
  assert.match(dispatcher?.target.href ?? '', /dispatcher\/orders\/order-1/);
});

test('backend breakdown copy with the vehicle label stays authoritative after REST resync', () => {
  const breakdownEvent = event(
    'vehicle_breakdown_affected_orders',
    [
      { id: 'vehicle-1', type: 'vehicle', version: 4 },
      { id: 'order-1', type: 'order', version: 7 },
    ],
  );
  const presentation = presentPushEvent('logist', breakdownEvent, {
    body: 'Борт Cadillac · AA 3333 AA став недоступним. Замовлення PF-2026-000001 повернуто в чергу для перепризначення.',
    title: 'Борт недоступний',
    orderNumbersById: new Map([['order-1', 'PF-2026-000001']]),
  });

  assert.equal(presentation?.title, 'Борт недоступний');
  assert.equal(
    presentation?.message,
    'Борт Cadillac · AA 3333 AA став недоступним. Замовлення PF-2026-000001 повернуто в чергу для перепризначення.',
  );
});

test('aggregate breakdown opens role lists for multiple orders and is available to dispatcher', () => {
  const breakdownEvent = event(
    'vehicle_breakdown_affected_orders',
    [
      { id: 'vehicle-1', type: 'vehicle', version: 4 },
      { id: 'order-1', type: 'order', version: 7 },
      { id: 'order-2', type: 'order', version: 6 },
    ],
  );

  const logist = presentPushEvent('logist', breakdownEvent);
  const dispatcher = presentPushEvent('dispatcher', breakdownEvent);

  assert.match(logist?.target.href ?? '', /logist\?tab=queue/);
  assert.match(dispatcher?.target.href ?? '', /^\/\(app\)\/dispatcher\?/);
  assert.equal(dispatcher?.aggregation?.authoritative, true);
  assert.equal(dispatcher?.aggregation?.affectedOrderCount, 2);
  assert.deepEqual(dispatcher?.aggregation?.affectedOrderIds, ['order-1', 'order-2']);
});

test('dispatcher does not receive a zero-order breakdown alert', () => {
  const breakdown = presentPushEvent('dispatcher', event(
    'vehicle_breakdown_affected_orders',
    [{ id: 'vehicle-1', type: 'vehicle', version: 4 }],
  ));

  assert.equal(breakdown, null);
});

test('driver push opens the exact trip or the shift tab from role-safe resources', () => {
  const trip = presentPushEvent('driver', event('planned_assignment_created', [
    { id: 'trip-1', type: 'driver_trip', version: 3 },
    { id: 'order-1', type: 'order', version: 7 },
  ]));
  const shift = presentPushEvent('driver', event('vehicle_or_shift_unavailable', [
    { id: 'shift-1', type: 'shift', version: 2 },
  ]));

  assert.match(trip?.target.href ?? '', /driver\?tab=trips/);
  assert.match(trip?.target.href ?? '', /tripId=trip-1/);
  assert.match(shift?.target.href ?? '', /driver\?tab=shift/);
});

test('driver order cancellation push names the order and the logist action', () => {
  const cancellation = presentPushEvent('driver', event('order_cancelled', [
    { id: 'order-1', type: 'order', version: 8 },
    { id: 'trip-1', type: 'driver_trip', version: 4 },
  ]), {
    orderNumbersById: new Map([['order-1', 'PF-2026-000159']]),
  });

  assert.equal(cancellation?.title, 'Замовлення скасовано');
  assert.equal(
    cancellation?.message,
    'Замовлення PF-2026-000159 скасовано логістом.',
  );
  assert.equal(cancellation?.id, 'driver:trip-cancelled:order-1');
  assert.match(cancellation?.target.href ?? '', /driver\?tab=trips/);
  assert.doesNotMatch(cancellation?.target.href ?? '', /tripId=/);
});

test('driver cancellation push shares assignment identity with snapshot and deduplicates either arrival order', async () => {
  const { InAppNotificationQueue } = await import('../src/state/inAppNotificationQueue.ts');
  const push = presentPushEvent('driver', event('order_cancelled', [
    { id: 'order-1', type: 'order', version: 8 },
  ]), { assignmentIdsByOrderId: new Map([['order-1', 'assignment-1']]) });
  assert.equal(push.id, 'driver:trip-cancelled:order-1:assignment-1');
  const snapshot = { ...push, title: 'Призначення знято' };
  for (const notices of [[push, snapshot], [snapshot, push]]) {
    const queue = new InAppNotificationQueue();
    assert.equal(queue.publish(notices[0]), true);
    assert.equal(queue.publish(notices[1]), false);
    const latePush = presentPushEvent('driver', event('order_cancelled', [
      { id: 'order-1', type: 'order', version: 8 },
    ]));
    assert.equal(queue.publish(latePush), false);
  }
});
