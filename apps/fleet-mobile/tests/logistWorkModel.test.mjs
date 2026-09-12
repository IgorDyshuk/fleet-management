import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getLogistWorkFilterCounts,
  getLogistWorkTerminalOrders,
  getLogistWorkStage,
  getWorkAttentionReason,
  isAssignedWorkOrder,
  isPendingUrgentWorkOrder,
  logistWorkFilterOrder,
} from '../src/features/logist/logistWorkModel.ts';
import { mockOrderFixtures } from '../src/services/orders/mockOrderFixtures.ts';

const assignment = (status) => ({ status });

test('work filters expose all records and keep terminal counts separate', () => {
  assert.deepEqual(logistWorkFilterOrder, ['all', 'active', 'completed', 'cancelled']);
  assert.deepEqual(
    getLogistWorkFilterCounts({
      pending: ['pending'],
      active: ['scheduled', 'in-progress'],
      cancelled: ['cancelled'],
      completed: ['completed'],
    }),
    { all: 5, active: 3, cancelled: 1, completed: 1 },
  );
});

test('work projection keeps pending urgent orders separate from assigned work', () => {
  const pending = { assignment: assignment('pending_driver'), priority: 'urgent', status: 'assigned' };
  const planned = { assignment: assignment('scheduled'), priority: 'planned', status: 'assigned' };
  const confirmed = { assignment: assignment('confirmed'), status: 'assigned' };
  const changed = {
    ...planned,
    attentionReasons: [{ code: 'order_changed', detectedAt: '2026-08-02T10:00:00.000Z', details: null, resolvedAt: null, resolvedBy: null, source: 'dispatcher', summary: 'Зміни замовлення' }],
    scheduledAt: '2026-08-03T10:00:00.000Z',
  };
  const conflicting = {
    ...planned,
    attentionReasons: [{ code: 'assignment_conflict', detectedAt: '2026-08-02T10:00:00.000Z', details: null, resolvedAt: null, resolvedBy: null, source: 'system', summary: 'Конфлікт графіка' }],
    scheduledAt: '2026-08-03T10:00:00.000Z',
  };

  assert.equal(isPendingUrgentWorkOrder(pending), true);
  assert.equal(isAssignedWorkOrder(pending), false);
  assert.equal(isAssignedWorkOrder(planned), true);
  assert.equal(isAssignedWorkOrder(confirmed), true);
  assert.equal(isAssignedWorkOrder(changed), false);
  assert.equal(isAssignedWorkOrder(conflicting), false);
});

test('work projection exposes the same operational stage for every role', () => {
  assert.equal(getLogistWorkStage({ assignment: assignment('scheduled'), status: 'assigned', tripStage: 'not_started' }), 'Заплановано');
  assert.equal(getLogistWorkStage({ assignment: assignment('confirmed'), status: 'assigned', tripStage: 'not_started' }), 'Підтверджено водієм');
  assert.equal(getLogistWorkStage({ assignment: assignment('confirmed'), status: 'in_progress', tripStage: 'departed_to_pickup' }), 'В дорозі до подачі');
  assert.equal(getLogistWorkStage({ assignment: assignment('confirmed'), status: 'in_progress', tripStage: 'arrived_pickup' }), 'Водій на місці подачі');
  assert.equal(getLogistWorkStage({ assignment: assignment('completed'), status: 'completed', tripStage: 'completed' }), 'Завершено');
});

test('terminal work filters keep completed and cancelled orders separate and newest first', () => {
  const orders = [
    { createdAt: '2026-08-01T08:00:00.000Z', orderNumber: 'PF-3', status: 'completed', updatedAt: '2026-08-03T08:00:00.000Z' },
    { createdAt: '2026-08-01T08:00:00.000Z', orderNumber: 'PF-1', status: 'cancelled', updatedAt: '2026-08-04T08:00:00.000Z' },
    { createdAt: '2026-08-01T08:00:00.000Z', orderNumber: 'PF-2', status: 'completed', updatedAt: '2026-08-05T08:00:00.000Z' },
    { createdAt: '2026-08-01T08:00:00.000Z', orderNumber: 'PF-4', status: 'assigned', updatedAt: '2026-08-06T08:00:00.000Z' },
  ];

  assert.deepEqual(
    getLogistWorkTerminalOrders(orders, 'completed').map((order) => order.orderNumber),
    ['PF-2', 'PF-3'],
  );
  assert.deepEqual(
    getLogistWorkTerminalOrders(orders, 'cancelled').map((order) => order.orderNumber),
    ['PF-1'],
  );
});

test('shared mock fixtures cover every card state on the logist work page', () => {
  const byId = (id) => mockOrderFixtures.find((order) => order.id === id);
  const pending = byId('mock-order-1253');
  const scheduled = byId('mock-order-1247');
  const confirmed = byId('mock-order-1252');
  const departedToPickup = byId('mock-order-1246');
  const arrivedPickup = byId('mock-order-1251');
  const departedToDestination = byId('mock-order-1249');
  const needsNewAssignment = byId('mock-order-1250');
  const completed = byId('mock-order-1245');
  const cancelled = byId('mock-order-1244');

  assert.ok(pending && isPendingUrgentWorkOrder(pending));
  assert.ok(scheduled && isAssignedWorkOrder(scheduled));
  assert.ok(confirmed && isAssignedWorkOrder(confirmed));
  assert.ok(departedToPickup && isAssignedWorkOrder(departedToPickup));
  assert.ok(arrivedPickup && isAssignedWorkOrder(arrivedPickup));
  assert.ok(departedToDestination && isAssignedWorkOrder(departedToDestination));
  assert.equal(getLogistWorkStage(scheduled), 'Заплановано');
  assert.equal(getLogistWorkStage(confirmed), 'Підтверджено водієм');
  assert.equal(getLogistWorkStage(departedToPickup), 'В дорозі до подачі');
  assert.equal(getLogistWorkStage(arrivedPickup), 'Водій на місці подачі');
  assert.equal(getLogistWorkStage(departedToDestination), 'В дорозі до призначення');
  assert.equal(getWorkAttentionReason(departedToDestination), null);
  assert.equal(needsNewAssignment?.status, 'waiting_logist');
  assert.equal(isAssignedWorkOrder(needsNewAssignment), false);
  assert.equal(getWorkAttentionReason({
    assignment: null,
    attentionReasons: [
      { code: 'manual_attention', detectedAt: '2026-08-13T10:00:00.000Z', details: null, resolvedAt: null, resolvedBy: null, source: 'logist', summary: 'Нове призначення' },
      { code: 'pickup_overdue', detectedAt: '2026-08-13T10:01:00.000Z', details: null, resolvedAt: null, resolvedBy: null, source: 'system', summary: 'Час подачі минув' },
    ],
    priority: 'planned',
    scheduledAt: '2026-08-13T09:00:00.000Z',
    status: 'in_progress',
  })?.code, 'pickup_overdue');
  assert.equal(completed?.status, 'completed');
  assert.equal(cancelled?.status, 'cancelled');
  assert.deepEqual(
    getLogistWorkTerminalOrders(mockOrderFixtures, 'completed').map((order) => order.orderNumber),
    ['PF-2026-01245'],
  );
  assert.deepEqual(
    getLogistWorkTerminalOrders(mockOrderFixtures, 'cancelled').map((order) => order.orderNumber),
    ['PF-2026-01244'],
  );
});
