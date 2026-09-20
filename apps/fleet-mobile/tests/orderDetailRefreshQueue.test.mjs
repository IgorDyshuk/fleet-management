import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getOrderPollingDelay,
  OrderDetailRefreshQueue,
  ORDER_POLLING_MAX_BACKOFF_MS,
} from '../src/state/OrderDetailRefreshQueue.ts';

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((nextResolve, nextReject) => {
    resolve = nextResolve;
    reject = nextReject;
  });
  return { promise, reject, resolve };
};

const flushPromises = async () => {
  await new Promise((resolve) => setImmediate(resolve));
};

const createFakeScheduler = () => {
  let nextTimerId = 1;
  let now = 0;
  const timers = new Map();
  return {
    clearTimer(timerId) {
      timers.delete(timerId);
    },
    now: () => now,
    runNext() {
      const next = [...timers.entries()].sort((left, right) =>
        left[1].at - right[1].at || left[0] - right[0])[0];
      assert.ok(next, 'Expected a scheduled queue wake-up.');
      const [timerId, timer] = next;
      timers.delete(timerId);
      now = timer.at;
      timer.callback();
    },
    setTimer(callback, delayMs) {
      const timerId = nextTimerId;
      nextTimerId += 1;
      timers.set(timerId, { at: now + delayMs, callback });
      return timerId;
    },
  };
};

test('detail refresh queue coalesces ids and caps a 1000-order burst at two requests', async () => {
  const requests = [];
  let active = 0;
  let maximumActive = 0;
  const queue = new OrderDetailRefreshQueue((orderId) => {
    active += 1;
    maximumActive = Math.max(maximumActive, active);
    const request = deferred();
    requests.push({ orderId, request });
    return request.promise.finally(() => {
      active -= 1;
    });
  }, { minStartIntervalMs: 0 });

  assert.equal(queue.enqueue('order-0'), true);
  assert.equal(queue.enqueue('order-0'), false);
  for (let index = 1; index < 1_000; index += 1) {
    queue.enqueue(`order-${index}`);
  }

  assert.equal(requests.length, 2);
  assert.equal(queue.getSnapshot().activeCount, 2);
  assert.equal(queue.getSnapshot().pendingCount, 998);
  requests[0].request.resolve();
  await flushPromises();
  assert.equal(requests.length, 3);
  assert.equal(maximumActive, 2);
  queue.dispose();
});

test('each client keeps the same concurrency bound under a 1000-order burst', () => {
  let totalStarted = 0;
  const queues = Array.from({ length: 5 }, () => new OrderDetailRefreshQueue(
    () => {
      totalStarted += 1;
      return new Promise(() => undefined);
    },
    { minStartIntervalMs: 0 },
  ));

  for (const queue of queues) {
    for (let index = 0; index < 1_000; index += 1) {
      queue.enqueue(`order-${index}`);
    }
    assert.equal(queue.getSnapshot().activeCount, 2);
    assert.equal(queue.getSnapshot().pendingCount, 998);
  }
  assert.equal(totalStarted, 10);
  queues.forEach((queue) => queue.dispose());
});

test('detail refresh retries failures with backoff and lets a new change go first', async () => {
  const scheduler = createFakeScheduler();
  const attempts = new Map();
  const queue = new OrderDetailRefreshQueue(async (orderId) => {
    const attempt = (attempts.get(orderId) ?? 0) + 1;
    attempts.set(orderId, attempt);
    if (orderId === 'failed-order' && attempt === 1) {
      throw new Error('offline');
    }
  }, {
    clearTimer: (timer) => scheduler.clearTimer(timer),
    maxConcurrency: 1,
    minStartIntervalMs: 500,
    now: scheduler.now,
    retryDelaysMs: [2_000],
    setTimer: (callback, delayMs) => scheduler.setTimer(callback, delayMs),
  });

  queue.enqueue('failed-order');
  await flushPromises();
  queue.enqueue('new-order');
  scheduler.runNext();
  await flushPromises();
  assert.equal(attempts.get('new-order'), 1);
  assert.equal(attempts.get('failed-order'), 1);
  scheduler.runNext();
  await flushPromises();
  assert.equal(attempts.get('failed-order'), 2);
  assert.equal(queue.getSnapshot().trackedCount, 0);
});

test('order list polling backs off after failures and resets to the base interval', () => {
  assert.equal(getOrderPollingDelay(2_000, 0), 2_000);
  assert.equal(getOrderPollingDelay(2_000, 1), 4_000);
  assert.equal(getOrderPollingDelay(2_000, 2), 8_000);
  assert.equal(getOrderPollingDelay(2_000, 20), ORDER_POLLING_MAX_BACKOFF_MS);
});
