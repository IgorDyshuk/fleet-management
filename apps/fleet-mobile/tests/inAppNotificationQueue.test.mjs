import assert from 'node:assert/strict';
import test from 'node:test';

import {
  InAppNotificationQueue,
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
