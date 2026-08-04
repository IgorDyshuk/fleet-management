import assert from 'node:assert/strict';
import test from 'node:test';

import { isSuccessfulPlannedAssignment } from '../src/features/logist/logistAssignmentResultModel.ts';

const assignedVehicle = {
  boardNumber: 'Борт 12',
  id: 'vehicle-12',
  model: 'Mercedes-Benz Sprinter',
  plateNumber: 'AA 1234 AB',
};

const scheduledAssignment = {
  assignedAt: '2026-08-04T08:00:00.000Z',
  assignedBy: { id: 'logist-1', name: 'Олена Кравченко', role: 'logist' },
  confirmationExpiresAt: null,
  id: 'assignment-1',
  orderId: 'order-1',
  status: 'scheduled',
  vehicleId: assignedVehicle.id,
};

const plannedAssignmentResult = {
  assignedVehicle,
  assignment: scheduledAssignment,
  priority: 'planned',
  status: 'assigned',
};

test('planned scheduled board assignment can open the logist result screen', () => {
  assert.equal(isSuccessfulPlannedAssignment(plannedAssignmentResult), true);
});

test('result screen rejects urgent, pending, and incomplete assignments', () => {
  assert.equal(isSuccessfulPlannedAssignment({
    ...plannedAssignmentResult,
    priority: 'urgent',
  }), false);
  assert.equal(isSuccessfulPlannedAssignment({
    ...plannedAssignmentResult,
    assignment: { ...scheduledAssignment, status: 'pending_driver' },
  }), false);
  assert.equal(isSuccessfulPlannedAssignment({
    ...plannedAssignmentResult,
    assignedVehicle: null,
  }), false);
  assert.equal(isSuccessfulPlannedAssignment({
    ...plannedAssignmentResult,
    status: 'waiting_logist',
  }), false);
});
