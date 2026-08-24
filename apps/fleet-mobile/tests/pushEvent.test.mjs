import assert from 'node:assert/strict';
import test from 'node:test';

import {
  readPushEventData,
} from '../src/services/push/pushEvent.ts';
import { presentPushEvent } from '../src/services/push/pushEventPresentation.ts';

const event = (overrides = {}) => ({
  eventId: 'a5a8e51c-c0c4-45ec-9c95-72f7e24afb31',
  schemaVersion: 1,
  type: 'order.status_changed',
  occurredAt: '2026-08-21T09:40:00.000Z',
  resources: [{ type: 'order', id: 'order-1', version: 8 }],
  notification: {
    kind: 'driver_confirmation_timeout',
    priority: 'critical',
    groupKey: null,
  },
  ...overrides,
});

test('accepts only the versioned role-safe PushEventData contract', () => {
  assert.deepEqual(readPushEventData(event()), event());
  assert.equal(readPushEventData(event({ schemaVersion: 2 })), null);
  assert.equal(readPushEventData(event({ notification: { kind: 'invented' } })), null);
  assert.equal(readPushEventData(event({ resources: [{ type: 'order', id: 'order-1', version: 0 }] })), null);
});

test('system event presentation navigates within the receiving role only', () => {
  const parsed = readPushEventData(event());
  assert.ok(parsed);

  const dispatcher = presentPushEvent('dispatcher', parsed, {
    title: 'Водій не відповів',
    body: 'Потрібне нове рішення.',
  });
  assert.equal(dispatcher?.id, parsed.eventId);
  assert.equal(dispatcher?.priority, 'critical');
  assert.equal(dispatcher?.target?.href, '/(app)/dispatcher/orders/order-1?notificationId=a5a8e51c-c0c4-45ec-9c95-72f7e24afb31');

  const driver = presentPushEvent('driver', parsed);
  assert.equal(driver?.target?.href, '/(app)/driver?tab=trips&notificationId=a5a8e51c-c0c4-45ec-9c95-72f7e24afb31');
});
