import assert from 'node:assert/strict';
import test from 'node:test';

import {
  filterLogistQueueGroups,
  getLogistQueueCount,
  getLogistQueueAttentionReason,
  groupLogistQueueOrders,
} from '../src/features/logist/logistQueueModel.ts';
import { mockOrderFixtures } from '../src/services/orders/mockOrderFixtures.ts';

const now = Date.parse('2026-08-02T10:00:00.000Z');
const base = mockOrderFixtures[0];

const order = (overrides) => ({
  ...base,
  createdAt: '2026-08-02T08:00:00.000Z',
  priority: 'planned',
  scheduledAt: '2026-08-03T10:00:00.000Z',
  status: 'waiting_logist',
  ...overrides,
});

test('logist queue keeps every waiting order in exactly one operational group', () => {
  const groups = groupLogistQueueOrders(
    [
      order({ id: 'overdue', orderNumber: 'PF-1', scheduledAt: '2026-08-02T09:00:00.000Z' }),
      order({ id: 'soon', orderNumber: 'PF-2', scheduledAt: '2026-08-02T11:30:00.000Z' }),
      order({ id: 'urgent', orderNumber: 'PF-3', priority: 'urgent', scheduledAt: '2026-08-02T09:30:00.000Z' }),
      order({ id: 'planned', orderNumber: 'PF-4' }),
      order({ id: 'assigned', orderNumber: 'PF-5', status: 'assigned' }),
    ],
    '',
    now,
  );

  assert.deepEqual(
    groups.attention.map((item) => [item.order.id, item.reason]),
    [
      ['overdue', 'overdue'],
      ['soon', 'scheduled_soon'],
    ],
  );
  assert.deepEqual(groups.urgent.map((item) => item.id), ['urgent']);
  assert.deepEqual(groups.planned.map((item) => item.id), ['planned']);
  assert.equal(getLogistQueueCount(groups), 4);
});

test('logist queue sorts attention and planned work by execution time and urgent work by wait time', () => {
  const groups = groupLogistQueueOrders(
    [
      order({ id: 'planned-later', orderNumber: 'PF-2', scheduledAt: '2026-08-04T10:00:00.000Z' }),
      order({ id: 'planned-earlier', orderNumber: 'PF-1', scheduledAt: '2026-08-03T08:00:00.000Z' }),
      order({ id: 'urgent-newer', orderNumber: 'PF-4', priority: 'urgent', createdAt: '2026-08-02T09:00:00.000Z' }),
      order({ id: 'urgent-older', orderNumber: 'PF-3', priority: 'urgent', createdAt: '2026-08-02T07:00:00.000Z' }),
    ],
    '',
    now,
  );

  assert.deepEqual(groups.planned.map((item) => item.id), [
    'planned-earlier',
    'planned-later',
  ]);
  assert.deepEqual(groups.urgent.map((item) => item.id), [
    'urgent-older',
    'urgent-newer',
  ]);
});

test('logist queue search covers operational list fields without mutating source orders', () => {
  const source = [
    order({
      customerName: 'Марія Коваль',
      destinationAddress: 'Київський крематорій',
      id: 'matching',
      orderNumber: 'PF-2026-99',
      pickupAddress: 'вул. Хрещатик, 1',
    }),
    order({ id: 'hidden', orderNumber: 'PF-2026-98' }),
  ];
  const groups = groupLogistQueueOrders(source, 'хрещатик', now);

  assert.deepEqual(groups.planned.map((item) => item.id), ['matching']);
  assert.equal(source[0].pickupAddress, 'вул. Хрещатик, 1');
  assert.notEqual(groups.planned[0], source[0]);
});

test('logist queue operational filters keep only their exclusive group', () => {
  const groups = groupLogistQueueOrders(
    [
      order({ id: 'attention', scheduledAt: '2026-08-02T09:00:00.000Z' }),
      order({ id: 'urgent', priority: 'urgent' }),
      order({ id: 'planned' }),
    ],
    '',
    now,
  );

  assert.equal(getLogistQueueCount(filterLogistQueueGroups(groups, 'all')), 3);
  assert.deepEqual(
    filterLogistQueueGroups(groups, 'attention').attention.map(
      (item) => item.order.id,
    ),
    ['attention'],
  );
  assert.deepEqual(
    filterLogistQueueGroups(groups, 'urgent').urgent.map((item) => item.id),
    ['urgent'],
  );
  assert.deepEqual(
    filterLogistQueueGroups(groups, 'planned').planned.map((item) => item.id),
    ['planned'],
  );
  assert.equal(groups.attention.length, 1);
  assert.equal(groups.urgent.length, 1);
  assert.equal(groups.planned.length, 1);
});

test('expired urgent confirmation stays in the general attention filter', () => {
  const timedOut = order({
    attentionReasons: [{
      code: 'driver_confirmation_timeout',
      detectedAt: '2026-08-02T10:00:00.000Z',
      details: null,
      resolvedAt: null,
      resolvedBy: null,
      source: 'system',
      summary: 'Водій не підтвердив готовність протягом 5 хвилин',
    }],
    id: 'timed-out',
    orderNumber: 'PF-TIMEOUT',
    priority: 'urgent',
  });
  const groups = groupLogistQueueOrders([timedOut], '', now);

  assert.deepEqual(groups.attention.map((item) => item.reason), ['driver_not_confirmed']);
  assert.equal(groups.urgent.length, 0);
  assert.equal(filterLogistQueueGroups(groups, 'attention').attention.length, 1);
  assert.equal(filterLogistQueueGroups(groups, 'urgent').attention.length, 0);
});

test('queue promotes active operational reasons including assigned order review', () => {
  const attentionReasons = ['resource_unavailable', 'assignment_conflict', 'manual_attention'].map((code, index) => ({
    code,
    detectedAt: `2026-08-02T10:0${index}:00.000Z`,
    details: null,
    resolvedAt: null,
    resolvedBy: null,
    source: 'system',
    summary: 'Текст може змінюватися',
  }));
  const groups = groupLogistQueueOrders([
    order({ id: 'resource', attentionReasons: [attentionReasons[0]], priority: 'urgent' }),
    order({ id: 'conflict', attentionReasons: [attentionReasons[1]], priority: 'planned' }),
    order({ id: 'manual', attentionReasons: [attentionReasons[2]], priority: 'urgent' }),
    order({
      id: 'changed-assigned',
      assignment: { status: 'scheduled' },
      attentionReasons: [{ ...attentionReasons[1], code: 'order_changed' }],
      status: 'assigned',
    }),
    order({
      id: 'conflict-assigned',
      assignment: { status: 'confirmed' },
      attentionReasons: [attentionReasons[1]],
      status: 'assigned',
    }),
  ], '', now);

  assert.deepEqual(groups.attention.map((item) => item.order.id), ['resource', 'conflict', 'manual', 'changed-assigned', 'conflict-assigned']);
  assert.equal(groups.attention.at(-1)?.attentionReason?.code, 'assignment_conflict');
  assert.equal(groups.planned.some((item) => item.id === 'changed-assigned'), false);
  assert.equal(groups.planned.some((item) => item.id === 'conflict-assigned'), false);
});

test('shared attention resolver exposes the same reason on assigned management cards', () => {
  const assigned = order({
    attentionReasons: [{
      code: 'driver_rejected',
      detectedAt: '2026-08-02T10:00:00.000Z',
      details: { driverRejectionReason: 'cannot_arrive_on_time' },
      resolvedAt: null,
      resolvedBy: null,
      source: 'driver',
      summary: 'Текст може змінюватися',
    }],
    id: 'assigned-attention',
    priority: 'urgent',
    status: 'assigned',
  });

  assert.equal(getLogistQueueAttentionReason(assigned)?.code, 'driver_rejected');
});

test('shared attention resolver promotes a stale soon reason to overdue', () => {
  const soon = order({
    attentionReasons: [{
      code: 'pickup_soon',
      detectedAt: '2026-08-02T08:00:00.000Z',
      details: { minutesUntilPickup: 30 },
      resolvedAt: null,
      resolvedBy: null,
      source: 'system',
      summary: 'Скоро час подачі',
    }],
    id: 'soon-now-overdue',
    scheduledAt: '2026-08-02T09:00:00.000Z',
    status: 'assigned',
  });

  assert.equal(
    getLogistQueueAttentionReason(soon, Date.parse('2026-08-02T09:01:00.000Z'))?.code,
    'pickup_overdue',
  );
  assert.equal(
    getLogistQueueAttentionReason(soon, Date.parse('2026-08-02T08:59:00.000Z'))?.code,
    'pickup_soon',
  );
});

test('shared mock queue covers every visual category, class and operation', () => {
  const soonFixture = mockOrderFixtures.find((order) => order.id === 'mock-attention-soon');
  assert.ok(soonFixture);
  const groups = groupLogistQueueOrders(
    mockOrderFixtures,
    '',
    Date.parse(soonFixture.scheduledAt) - 30 * 60_000,
  );
  const categoryOrders = [
    groups.attention.map((item) => item.order),
    groups.urgent,
    groups.planned,
  ];

  // The fixture uses relative schedules, so an item can legitimately move
  // between `planned` and time attention while the visual coverage remains
  // identical. This test protects category coverage, not a clock-dependent
  // distribution.
  assert.ok(categoryOrders.every((orders) => orders.length > 0));
  for (const orders of categoryOrders) {
    assert.deepEqual(
      [...new Set(orders.map((item) => item.serviceClass))].sort(),
      ['standard', 'vip'],
    );
  }
  assert.deepEqual(
    [...new Set(categoryOrders.flat().map((item) => item.operationType))].sort(),
    [
      'cemetery_procession',
      'cremation_transit',
      'home_carry_out',
      'mortuary_pickup',
    ],
  );
  const attentionReasons = new Set(groups.attention.map((item) => item.reason));
  for (const expectedReason of [
    'assignment_conflict',
    'driver_not_confirmed',
    'manual_attention',
    'order_changed',
    'overdue',
    'resource_unavailable',
    'scheduled_soon',
  ]) {
    assert.ok(attentionReasons.has(expectedReason));
  }
  assert.equal(
    getLogistQueueCount(groups),
    categoryOrders.reduce((count, orders) => count + orders.length, 0),
  );
});
