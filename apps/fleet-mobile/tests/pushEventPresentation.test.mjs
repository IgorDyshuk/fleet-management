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

test('canonical single-order breakdown copy overrides a generic server count', () => {
  const breakdownEvent = event(
    'vehicle_breakdown_affected_orders',
    [
      { id: 'vehicle-1', type: 'vehicle', version: 4 },
      { id: 'order-1', type: 'order', version: 7 },
    ],
  );
  const presentation = presentPushEvent('logist', breakdownEvent, {
    body: 'Борт AA 3333 AA став недоступним: затронуто 1 замовлення.',
    orderNumbersById: new Map([['order-1', 'PF-2026-000001']]),
  });

  assert.match(presentation?.message ?? '', /PF-2026-000001/);
  assert.doesNotMatch(presentation?.message ?? '', /затронуто 1/);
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
