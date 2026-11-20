import assert from 'node:assert/strict';
import test from 'node:test';
import { DispatcherNotificationObserver, InAppNotificationQueue, notificationOrderId } from '../src/features/workspace/notificationObserver.ts';
import { createNotificationExample, notificationExamples } from '../src/features/workspace/notificationExamples.ts';
import { createPreviewOrderFixtures } from '../src/features/workspace/previewOrderFixtures.ts';

const orders = createPreviewOrderFixtures();
const source = orders.find((order) => ['waiting_logist', 'created'].includes(order.status));
const board = orders.find((order) => order.assignedVehicle && order.assignment && order.id !== source.id);

const expected = {
  assigned: ['Борт призначено', 'normal'], reassigned: ['Борт призначено', 'normal'],
  accepted: ['Водій підтвердив рейс', 'normal'], driver_rejected: ['Водій відмовив', 'critical'],
  driver_confirmation_timeout: ['Водій не відповів', 'critical'], resource_unavailable: ['Борт недоступний', 'critical'],
  breakdown: ['Борт недоступний', 'critical'], pickup_soon: ['Скоро подача без борта', 'critical'],
  pickup_overdue: ['Подача без борта', 'critical'], cancelled: ['Замовлення скасовано', 'high'],
  completed: ['Рейс завершено', 'normal'],
};
for (const [kind] of notificationExamples) test(`mobile policy: ${kind} has correct priority and web destination`, () => {
  const notifications = createNotificationExample(kind, source, board);
  assert.equal(notifications.length, 1);
  const [notification] = notifications;
  assert.deepEqual([notification.title, notification.priority], expected[kind]);
  assert.equal(notificationOrderId(notification), kind === 'breakdown' ? null : source.id);
  if (kind === 'breakdown') {
    assert.equal(notification.aggregation.affectedOrderCount, 2);
    assert.equal(notification.presentationPriority, 'primary');
  }
  if (kind === 'resource_unavailable' || kind === 'breakdown') assert.ok(notification.message.includes(board.assignedVehicle.boardNumber));
});

test('initial load, own writes, new orders and intermediate trip stages stay silent; external completion alerts once', () => {
  const observer = new DispatcherNotificationObserver();
  assert.deepEqual(observer.observe([source]), []);
  const own = { ...source, version: (source.version ?? 1) + 1, comment: 'Own edit' };
  observer.acknowledge(own);
  assert.deepEqual(observer.observe([source]), []); // stale in-flight response
  assert.equal(observer.knownOrders()[0].version, own.version);
  assert.deepEqual(observer.observe([own, { ...source, id: 'new-own-order' }]), []);
  const intermediate = { ...own, tripStage: 'arrived', version: own.version + 1 };
  assert.deepEqual(observer.observe([intermediate]), []);
  const completed = { ...intermediate, status: 'completed', version: intermediate.version + 1 };
  assert.equal(observer.observe([completed])[0].title, 'Рейс завершено');
  assert.deepEqual(observer.observe([completed]), []);
  // A broken vehicle with no affected orders has no dispatcher projection event.
  assert.deepEqual(observer.observe([]), []);
});

test('shared queue deduplicates repeated deliveries and puts a breakdown ahead of secondary alerts', () => {
  const queue = new InAppNotificationQueue();
  const secondary = createNotificationExample('pickup_soon', source, board)[0];
  const primary = createNotificationExample('breakdown', source, board)[0];
  assert.equal(queue.publish(secondary), true);
  assert.equal(queue.publish(secondary), false);
  queue.publish(primary);
  assert.equal(queue.getActive().id, primary.id);
  queue.dismiss(primary.id);
  assert.equal(queue.getActive().id, secondary.id);
  queue.clearPresentation();
  assert.equal(queue.publish(secondary), false);
});

test('partial breakdown projections expand from one to all affected orders before presentation', () => {
  const observer = new DispatcherNotificationObserver();
  const first = { ...source, attentionReasons: [] };
  const second = { ...board, attentionReasons: [] };
  observer.observe([first, second]);
  const reason = { code: 'resource_unavailable', detectedAt: '2026-11-20T12:00:00Z', resolvedAt: null, resolvedBy: null,
    source: 'system', summary: '', details: { incidentId: 'incident-1', vehicleId: board.assignedVehicle.id } };
  const brokenFirst = { ...first, attentionReasons: [reason], assignedVehicle: null };
  assert.equal(observer.observe([brokenFirst, second])[0].aggregation.affectedOrderCount, 1);
  const brokenSecond = { ...second, attentionReasons: [reason], assignedVehicle: null };
  const notifications = observer.observe([brokenFirst, brokenSecond]);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].aggregation.affectedOrderCount, 2);
  assert.deepEqual(observer.observe([brokenFirst, brokenSecond]), []);
});
