import assert from 'node:assert/strict';
import test from 'node:test';

import {
  InAppNotificationQueue,
  isSameNotificationIncident,
} from '../src/state/inAppNotificationQueue.ts';

const notification = (id) => ({
  id,
  message: `Повідомлення ${id}`,
  priority: 'normal',
  role: 'driver',
  target: null,
  title: 'Тест',
});

test('in-app notification queue displays messages in order and ignores duplicates', () => {
  const queue = new InAppNotificationQueue();

  assert.equal(queue.publish(notification('event-1')), true);
  assert.equal(queue.publish(notification('event-1')), false);
  assert.equal(queue.publish(notification('event-2')), true);
  assert.equal(queue.getActive()?.id, 'event-1');

  assert.equal(queue.dismiss('event-1'), true);
  assert.equal(queue.getActive()?.id, 'event-2');
  assert.equal(queue.dismiss('other-event'), false);

  assert.equal(queue.dismiss(), true);
  assert.equal(queue.getActive(), null);
});

test('in-app notification queue clears delivered ids with the authenticated session', () => {
  const queue = new InAppNotificationQueue();
  queue.publish(notification('event-1'));
  queue.reset();

  assert.equal(queue.getActive(), null);
  assert.equal(queue.publish(notification('event-1')), true);
});

test('a board-breakdown primary alert interrupts secondary critical alerts', () => {
  const queue = new InAppNotificationQueue();
  const pickupSoon = { ...notification('pickup-soon'), priority: 'critical' };
  const breakdown = {
    ...notification('vehicle-breakdown'),
    priority: 'critical',
    presentationPriority: 'primary',
  };

  queue.publish(pickupSoon);
  queue.publish(breakdown);

  assert.equal(queue.getActive()?.id, 'vehicle-breakdown');
  assert.equal(queue.dismiss('vehicle-breakdown'), true);
  assert.equal(queue.getActive()?.id, 'pickup-soon');
});

test('a secondary alert published after a board breakdown stays next in the queue', () => {
  const queue = new InAppNotificationQueue();
  const breakdown = {
    ...notification('vehicle-breakdown'),
    aggregation: {
      affectedOrderCount: 1,
      affectedOrderIds: ['order-1'],
      key: 'vehicle-breakdown:vehicle-1',
    },
    presentationPriority: 'primary',
  };
  const pickupSoon = { ...notification('pickup-soon'), priority: 'critical' };

  queue.publish(breakdown);
  queue.publish(pickupSoon);

  assert.equal(queue.getActive()?.id, 'vehicle-breakdown');
  assert.equal(queue.dismiss('vehicle-breakdown'), true);
  assert.equal(queue.getActive()?.id, 'pickup-soon');
});

test('a new breakdown version or incident is not suppressed by an older receipt for the same board', () => {
  const aggregation = { affectedOrderCount: 1, key: 'vehicle-breakdown:vehicle-1', vehicleVersion: 3 };
  assert.equal(isSameNotificationIncident(aggregation, { ...aggregation }), true);
  assert.equal(isSameNotificationIncident(aggregation, { ...aggregation, vehicleVersion: 7 }), false);
  assert.equal(isSameNotificationIncident(
    { ...aggregation, incidentId: 'incident-1' },
    { ...aggregation, incidentId: 'incident-2' },
  ), false);
  // Compact legacy fallback lacks a version; preserve same-incident collapse.
  assert.equal(isSameNotificationIncident(aggregation, { affectedOrderCount: 2, key: aggregation.key }), true);
});
