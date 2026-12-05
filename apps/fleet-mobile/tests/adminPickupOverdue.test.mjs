import assert from 'node:assert/strict';
import test from 'node:test';

import { getAdminAttentionDescription, startAdminOverdueClock } from '../src/features/admin/adminPickupOverdue.ts';
import { getAdminAttentionEventDetailPresentation } from '../src/features/admin/adminAttentionEventPresentation.ts';
import { HttpAdminOverviewService } from '../src/services/admin/httpAdminOverviewService.ts';

const pickup = '2026-12-03T17:40:15+02:00';
const origin = Date.parse(pickup);
const event = {
  badge: 'Прострочено', description: 'Час подачі прострочено на 0 хв', problem: 'Старий текст',
  elapsed: '03.12', id: 'overdue', occurredAt: '2026-12-03T15:40:15Z',
  targetId: 'order-test', targetType: 'order', severity: 'warning', title: 'Тестове замовлення',
  pickupOverdue: { scheduledAt: pickup },
};

test('overdue uses pickup timestamp and current phone time, with days, hours and minutes', () => {
  for (const [minutes, text] of [[1, '1 хв'], [59, '59 хв'], [60, '1 год'], [61, '1 год 1 хв'],
    [1439, '23 год 59 хв'], [1440, '1 дн'], [1441, '1 дн 1 хв'], [3075, '2 дн 3 год 15 хв']]) {
    assert.equal(getAdminAttentionDescription(event, origin + minutes * 60_000), `Час подачі прострочено на ${text}`);
  }
  assert.equal(getAdminAttentionDescription(event, origin + 59_999), 'Час подачі прострочено менше ніж на 1 хв');
  assert.equal(getAdminAttentionDescription(event, origin), 'Час подачі прострочено менше ніж на 1 хв');
  assert.equal(getAdminAttentionDescription(event, origin - 1), 'Час подачі ще не настав');
  assert.equal(getAdminAttentionDescription({ ...event, pickupOverdue: { scheduledAt: '2026-12-03T15:40:15Z' } }, origin + 60_000),
    getAdminAttentionDescription(event, origin + 60_000));
});

test('invalid or missing pickup never displays saved zero; unrelated events preserve their text', () => {
  for (const scheduledAt of [null, '', 'invalid']) {
    assert.equal(getAdminAttentionDescription({ ...event, pickupOverdue: { scheduledAt } }, origin), 'Час подачі минув');
  }
  assert.equal(getAdminAttentionDescription(event, NaN), 'Час подачі минув');
  assert.equal(getAdminAttentionDescription({ ...event, pickupOverdue: undefined }, origin), event.description);
});

test('detail subtitle and problem share the same live calculation and respond to pickup changes', () => {
  const now = origin + 3075 * 60_000;
  const presentation = getAdminAttentionEventDetailPresentation(event, now);
  assert.equal(presentation.subtitle, getAdminAttentionDescription(event, now));
  assert.equal(presentation.problem, presentation.subtitle);
  const moved = { ...event, pickupOverdue: { scheduledAt: new Date(now - 60_000).toISOString() } };
  assert.equal(getAdminAttentionEventDetailPresentation(moved, now).problem, 'Час подачі прострочено на 1 хв');
});

test('minute clock updates immediately, aligns to pickup minutes, stops and resumes with current time', () => {
  let now = origin + 59_900;
  let timer;
  const ticks = [];
  const runtime = {
    now: () => now,
    schedule(callback, delay) { timer = { callback, delay }; return timer; },
    cancel(handle) { assert.equal(handle, timer); timer = undefined; },
  };
  const stop = startAdminOverdueClock((value) => ticks.push(value), pickup, runtime);
  assert.deepEqual(ticks, [now]);
  assert.equal(timer.delay, 100);
  const firstCallback = timer.callback;
  now = origin + 60_000;
  firstCallback();
  assert.equal(ticks.at(-1), now);
  assert.equal(timer.delay, 60_000);
  const lateCallback = timer.callback;
  stop();
  assert.equal(timer, undefined);
  now += 2 * 86400_000;
  lateCallback();
  assert.equal(ticks.length, 2);
  const stopAfterResume = startAdminOverdueClock((value) => ticks.push(value), pickup, runtime);
  assert.equal(ticks.at(-1), now);
  stopAfterResume();
});

test('canonical pickup enriches matching server event without duplicate or extra detail requests', async () => {
  const requests = [];
  const service = new HttpAdminOverviewService({ async request(request) {
    requests.push(request);
    if (request.path === '/api/v1/admin/overview') return {
      calculatedAt: '2026-12-05T15:40:15Z',
      metrics: { driversOnShift: { current: 0, total: 0 }, availableVehicles: { current: 0, total: 0 }, activeOrders: { current: 1 }, attentionItems: { current: 1 } },
      attentionEvents: [{ ...event, pickupOverdue: undefined, id: 'server-overdue' }], recentEvents: [],
    };
    return { data: [{ id: event.targetId, publicNumber: 'PF-TEST', scheduledAt: pickup,
      attentionReasons: [{ code: 'pickup_overdue', detectedAt: event.occurredAt, details: { overdueMinutes: 0 },
        id: 'canonical-overdue', resolvedAt: null, summary: 'Застарілий текст' }] }],
      meta: { hasMore: false, nextCursor: null } };
  } });
  const result = await service.getOverview();
  assert.equal(result.attentionEvents.length, 1);
  assert.equal(result.attentionEvents[0].id, 'server-overdue');
  assert.equal(result.attentionEvents[0].pickupOverdue.scheduledAt, pickup);
  assert.equal(getAdminAttentionDescription(result.attentionEvents[0], origin + 3075 * 60_000), 'Час подачі прострочено на 2 дн 3 год 15 хв');
  assert.deepEqual(requests.map(({ path }) => path), ['/api/v1/admin/overview', '/api/v1/orders']);
});
