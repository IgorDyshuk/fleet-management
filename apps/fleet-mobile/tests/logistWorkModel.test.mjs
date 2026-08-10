import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getLogistWorkStage,
  isAssignedWorkOrder,
  isPendingUrgentWorkOrder,
} from '../src/features/logist/logistWorkModel.ts';

const assignment = (status) => ({ status });

test('work projection keeps pending urgent orders separate from assigned work', () => {
  const pending = { assignment: assignment('pending_driver'), priority: 'urgent', status: 'assigned' };
  const planned = { assignment: assignment('scheduled'), priority: 'planned', status: 'assigned' };
  const confirmed = { assignment: assignment('confirmed'), status: 'assigned' };

  assert.equal(isPendingUrgentWorkOrder(pending), true);
  assert.equal(isAssignedWorkOrder(pending), false);
  assert.equal(isAssignedWorkOrder(planned), true);
  assert.equal(isAssignedWorkOrder(confirmed), true);
});

test('work projection exposes the same operational stage for every role', () => {
  assert.equal(getLogistWorkStage({ assignment: assignment('scheduled'), status: 'assigned', tripStage: 'not_started' }), 'Заплановано');
  assert.equal(getLogistWorkStage({ assignment: assignment('confirmed'), status: 'assigned', tripStage: 'not_started' }), 'Підтверджено водієм');
  assert.equal(getLogistWorkStage({ assignment: assignment('confirmed'), status: 'in_progress', tripStage: 'departed_to_pickup' }), 'В дорозі до подачі');
  assert.equal(getLogistWorkStage({ assignment: assignment('confirmed'), status: 'in_progress', tripStage: 'arrived_pickup' }), 'Водій на місці подачі');
  assert.equal(getLogistWorkStage({ assignment: assignment('completed'), status: 'completed', tripStage: 'completed' }), 'Завершено');
});
