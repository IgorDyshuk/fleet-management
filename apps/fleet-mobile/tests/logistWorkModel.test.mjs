import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getLogistWorkTerminalOrders,
  getLogistWorkStage,
  isAssignedWorkOrder,
  isPendingUrgentWorkOrder,
} from '../src/features/logist/logistWorkModel.ts';

const assignment = (status) => ({ status });

test('work projection keeps pending urgent orders separate from assigned work', () => {
  const pending = { assignment: assignment('pending_driver'), priority: 'urgent', status: 'assigned' };
  const planned = { assignment: assignment('scheduled'), priority: 'planned', status: 'assigned' };
  const confirmed = { assignment: assignment('confirmed'), status: 'assigned' };
  const changed = {
    ...planned,
    attentionReasons: [{ code: 'order_changed', detectedAt: '2026-08-02T10:00:00.000Z', details: null, resolvedAt: null, resolvedBy: null, source: 'dispatcher', summary: 'Зміни замовлення' }],
    scheduledAt: '2026-08-03T10:00:00.000Z',
  };

  assert.equal(isPendingUrgentWorkOrder(pending), true);
  assert.equal(isAssignedWorkOrder(pending), false);
  assert.equal(isAssignedWorkOrder(planned), true);
  assert.equal(isAssignedWorkOrder(confirmed), true);
  assert.equal(isAssignedWorkOrder(changed), false);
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
