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

  assert.equal(breakdown?.title, 'Поломка борта');
  assert.match(breakdown?.target.href ?? '', /logist\?tab=queue/);
});
