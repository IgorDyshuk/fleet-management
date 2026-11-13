import assert from 'node:assert/strict';
import test from 'node:test';

import { NotificationPresentationLifecycle } from '../src/state/notificationPresentationLifecycle.ts';
import { InAppNotificationQueue } from '../src/state/inAppNotificationQueue.ts';
import { getDriverInAppNotifications } from '../src/features/driver/driverInAppNotifications.ts';
import { getLogistInAppNotifications } from '../src/features/logist/logistInAppNotifications.ts';
import { presentPushEvent } from '../src/services/push/pushEventPresentation.ts';

const snapshot = (trips = []) => ({ users: [], vehicles: [], shifts: [], trips });
const trip = (overrides = {}) => ({
  id: 'trip-1', orderId: 'order-1', assignmentId: 'assignment-1',
  orderNumber: 'PF-TEST-1', priority: 'planned', status: 'assigned',
  scheduledAt: '2030-01-01T12:00:00.000Z', scheduledEndAt: '2030-01-01T13:00:00.000Z',
  pickupAddress: 'pickup', destinationAddress: 'destination', operationName: 'operation',
  serviceClass: 'standard', dispatcherComment: '', vehicleId: 'vehicle-1', ...overrides,
});
const event = (overrides = {}) => ({
  eventId: 'server-event-1', schemaVersion: 1, type: 'order.updated',
  occurredAt: '2026-11-13T12:00:00.000Z',
  resources: [{ type: 'order', id: 'order-1', version: 2 }],
  notification: { kind: 'planned_assignment_created', priority: 'normal', groupKey: null },
  ...overrides,
});
const deferred = () => {
  let resolve;
  const promise = new Promise((complete) => { resolve = complete; });
  return { promise, resolve };
};

// Exercise the production lifecycle with the real projection model and queue.
// `receive` has the same ownership as FleetProvider.applySnapshot: data always
// updates, optional presentation is gated separately.
const workspace = () => {
  const lifecycle = new NotificationPresentationLifecycle(true);
  const queue = new InAppNotificationQueue();
  let previous = snapshot();
  let server = snapshot();
  const receive = (next) => {
    for (const notification of getDriverInAppNotifications(previous, next, 'driver-1')) {
      if (lifecycle.canPresent) queue.publish(notification);
    }
    previous = next;
  };
  lifecycle.register('fleet', async () => { receive(server); });
  return {
    lifecycle, queue, receive,
    get current() { return previous; },
    setServer: (next) => { server = next; },
  };
};

test('cold start establishes a fresh baseline and new foreground work still alerts once', async () => {
  const app = workspace();
  app.setServer(snapshot([trip()]));
  await app.lifecycle.reconcile();
  assert.equal(app.queue.getActive(), null);
  assert.equal(app.current.trips.length, 1);
  const second = trip({ id: 'trip-2', orderId: 'order-2', assignmentId: 'assignment-2' });
  app.receive(snapshot([trip(), second]));
  const active = app.queue.getActive();
  assert.equal(active.title, 'Новий плановий рейс');
  app.receive(snapshot([trip(), second]));
  app.queue.dismiss(active.id);
  assert.equal(app.queue.getActive(), null);
});

test('one foreground push plus its polling snapshot produces a single internal notification', async () => {
  const app = workspace();
  await app.lifecycle.reconcile();
  const handlePush = () => {
    if (app.lifecycle.rememberEvent('received:server-event-1')) app.receive(snapshot([trip()]));
  };
  handlePush();
  app.receive(snapshot([trip()]));
  handlePush();
  assert.equal(app.queue.getActive().title, 'Новий плановий рейс');
  app.queue.dismiss();
  assert.equal(app.queue.getActive(), null);
});

test('deduplicating receipt does not swallow the first tap or carry receipt IDs to another account', async () => {
  const oldUser = new NotificationPresentationLifecycle(true);
  assert.equal(oldUser.rememberEvent('received:event-1'), true);
  assert.equal(oldUser.rememberEvent('received:event-1'), false);
  assert.equal(oldUser.rememberEvent('response:event-1'), true);
  assert.equal(oldUser.rememberEvent('response:event-1'), false);
  oldUser.dispose();
  assert.equal(oldUser.rememberEvent('response:event-2'), false);
  const newUser = new NotificationPresentationLifecycle(true);
  assert.equal(newUser.rememberEvent('received:event-1'), true);
});

test('manual foreground after a background change suppresses replay without needing a push receipt', async () => {
  const app = workspace();
  await app.lifecycle.reconcile();
  app.lifecycle.suspend();
  app.queue.clearPresentation();
  app.setServer(snapshot([trip()]));
  await app.lifecycle.resume();
  app.receive(snapshot([trip()]));
  assert.equal(app.queue.getActive(), null);
  app.receive(snapshot([trip({ dispatcherComment: 'new foreground change' })]));
  assert.equal(app.queue.getActive().title, 'Змінено умови рейсу');
});

test('push tap resync is silent despite different server event and fallback IDs; navigation can proceed', async () => {
  const app = workspace();
  await app.lifecycle.reconcile();
  const push = event();
  const fallbackId = getDriverInAppNotifications(snapshot(), snapshot([trip()]), 'driver-1')[0].id;
  assert.notEqual(push.eventId, fallbackId);
  let target;
  await app.lifecycle.runSilently(async () => {
    app.receive(snapshot([trip()]));
    target = presentPushEvent('driver', push).target;
  });
  assert.equal(app.queue.getActive(), null);
  assert.ok(target.href.startsWith('/(app)/driver'));
  app.receive(snapshot([trip()]));
  assert.equal(app.queue.getActive(), null);
  app.receive(snapshot([trip({ dispatcherComment: 'later version' })]));
  assert.equal(app.queue.getActive().title, 'Змінено умови рейсу');
});

test('queued/visible banners disappear on background while their deduplication survives', () => {
  const queue = new InAppNotificationQueue();
  const notices = getDriverInAppNotifications(snapshot(), snapshot([
    trip(), trip({ id: 'trip-2', orderId: 'order-2' }),
  ]), 'driver-1');
  notices.forEach((notice) => queue.publish(notice));
  queue.clearPresentation();
  assert.equal(queue.getActive(), null);
  assert.equal(queue.publish(notices[0]), false);
  assert.equal(queue.publish(notices[1]), false);
});

test('all baseline sources complete before alerts resume, including slow canonical detail', async () => {
  const lifecycle = new NotificationPresentationLifecycle(true);
  const detail = deferred();
  lifecycle.register('orders', () => detail.promise);
  lifecycle.register('fleet', async () => undefined);
  const completion = lifecycle.reconcile();
  await Promise.resolve();
  assert.equal(lifecycle.canPresent, false);
  detail.resolve();
  assert.equal(await completion, true);
  assert.equal(lifecycle.canPresent, true);
});

test('a new foreground push arriving during catch-up can wait for baseline then alert', async () => {
  const lifecycle = new NotificationPresentationLifecycle(true);
  const baseline = deferred();
  lifecycle.register('orders', () => baseline.promise);
  const loading = lifecycle.reconcile();
  const newForegroundEvent = lifecycle.waitUntilReady();
  baseline.resolve();
  await loading;
  assert.equal(await newForegroundEvent, true);
  const queue = new InAppNotificationQueue();
  assert.equal(queue.publish(presentPushEvent('logist', event({
    notification: { kind: 'planned_order_created', priority: 'normal', groupKey: null },
  }))), true);
});

test('older synchronization cannot reopen presentation after background or session change', async () => {
  const lifecycle = new NotificationPresentationLifecycle(true);
  const oldRead = deferred();
  lifecycle.register('orders', () => oldRead.promise);
  const oldCompletion = lifecycle.reconcile();
  const oldWaiter = lifecycle.waitUntilReady();
  lifecycle.dispose();
  oldRead.resolve();
  assert.equal(await oldCompletion, false);
  assert.equal(await oldWaiter, false);
  assert.equal(lifecycle.canPresent, false);
  const nextUser = new NotificationPresentationLifecycle(true);
  assert.equal(await nextUser.reconcile(), true);
  assert.equal(nextUser.canPresent, true);
});

test('a failed baseline stays silent, completes outstanding sources, and can recover', async () => {
  const lifecycle = new NotificationPresentationLifecycle(true);
  let failed = true;
  const slow = deferred();
  lifecycle.register('orders', async () => { if (failed) throw new Error('offline'); });
  lifecycle.register('fleet', () => slow.promise);
  let completed = false;
  const first = lifecycle.reconcile().then((result) => { completed = true; return result; });
  await Promise.resolve();
  assert.equal(completed, false);
  slow.resolve();
  assert.equal(await first, false);
  assert.equal(lifecycle.canPresent, false);
  failed = false;
  assert.equal(await lifecycle.reconcile(), true);
});

test('a stale pre-resume batched callback is distinguishable even after presentation resumes', async () => {
  const lifecycle = new NotificationPresentationLifecycle(true);
  await lifecycle.reconcile();
  const oldBatchGeneration = lifecycle.generation;
  lifecycle.suspend();
  await lifecycle.resume();
  assert.notEqual(oldBatchGeneration, lifecycle.generation);
  assert.equal(lifecycle.canPresent, true);
});

test('nested silent resync and a failed detail release the presentation barrier', async () => {
  const lifecycle = new NotificationPresentationLifecycle(true);
  await lifecycle.reconcile();
  await assert.rejects(lifecycle.runSilently(async () => {
    await lifecycle.runSilently(async () => assert.equal(lifecycle.canPresent, false));
    assert.equal(lifecycle.canPresent, false);
    throw new Error('404');
  }));
  assert.equal(lifecycle.canPresent, true);
});

test('urgent offers survive silent catch-up and have no optional extra driver banner', async () => {
  const app = workspace();
  app.setServer(snapshot([trip({ priority: 'urgent', status: 'pending_driver' })]));
  await app.lifecycle.reconcile();
  assert.equal(app.queue.getActive(), null);
  assert.equal(app.current.trips[0].status, 'pending_driver');
});

test('aggregate breakdown with several order events is silent on catch-up, later incidents remain eligible', async () => {
  const lifecycle = new NotificationPresentationLifecycle(true);
  const queue = new InAppNotificationQueue();
  const aggregate = event({
    resources: [{ type: 'vehicle', id: 'vehicle-1', version: 3 },
      { type: 'order', id: 'order-1', version: 4 }, { type: 'order', id: 'order-2', version: 5 }],
    notification: { kind: 'vehicle_breakdown_affected_orders', priority: 'critical', groupKey: 'incident-1' },
  });
  const publish = (next) => { if (lifecycle.canPresent) queue.publish(presentPushEvent('logist', next)); };
  lifecycle.register('orders', async () => publish(aggregate));
  await lifecycle.reconcile();
  assert.equal(queue.getActive(), null);
  publish({ ...aggregate, eventId: 'incident-2', resources: [{ type: 'vehicle', id: 'vehicle-1', version: 7 }] });
  assert.equal(queue.getActive().id, 'vehicle-breakdown:vehicle-1:v7');
});

test('fresh baseline prevents logist reason replay while a new reason for the same order still alerts', async () => {
  const lifecycle = new NotificationPresentationLifecycle(true);
  const queue = new InAppNotificationQueue();
  const reason = (detectedAt) => ({ code: 'driver_rejected', detectedAt, resolvedAt: null });
  const order = { id: 'order-1', orderNumber: 'PF-TEST', status: 'waiting_logist',
    scheduledAt: '2030-01-01T12:00:00Z', priority: 'urgent', attentionReasons: [] };
  let previous = { 'order-1': order };
  const receive = (nextOrder) => {
    const next = { 'order-1': nextOrder };
    for (const notice of getLogistInAppNotifications(previous, next)) {
      if (lifecycle.canPresent) queue.publish(notice);
    }
    previous = next;
  };
  lifecycle.register('orders', async () => receive({ ...order, attentionReasons: [reason('2026-11-13T10:00:00Z')] }));
  await lifecycle.reconcile();
  assert.equal(queue.getActive(), null);
  receive({ ...order, attentionReasons: [reason('2026-11-13T11:00:00Z')] });
  assert.equal(queue.getActive().title, 'Водій відмовив');
});
