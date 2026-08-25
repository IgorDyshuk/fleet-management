import assert from 'node:assert/strict';
import test from 'node:test';

import {
  canRunLogistAssignmentWizard,
  getLogistAssignmentAction,
  isOrderVersionConflict,
  logistAssignmentActionCopy,
} from '../src/features/logist/logistAssignmentActionModel.ts';

const at = '2026-08-10T09:00:00.000Z';
const base = {
  assignment: null,
  attentionReasons: [],
  priority: 'planned',
  scheduledAt: '2026-08-10T12:00:00.000Z',
  status: 'waiting_logist',
};

test('logist detail action follows assignment and execution state', () => {
  assert.equal(getLogistAssignmentAction(base, Date.parse(at)), 'start_assignment');
  assert.equal(getLogistAssignmentAction({
    ...base,
    assignment: { status: 'scheduled' },
    status: 'assigned',
  }, Date.parse(at)), 'change_assignment');
  assert.equal(getLogistAssignmentAction({
    ...base,
    assignment: { status: 'pending_driver' },
    priority: 'urgent',
    status: 'assigned',
  }, Date.parse(at)), 'none');
  assert.equal(getLogistAssignmentAction({
    ...base,
    assignment: { status: 'confirmed' },
    attentionReasons: [{
      code: 'order_changed',
      detectedAt: at,
      details: null,
      resolvedAt: null,
      resolvedBy: null,
      source: 'dispatcher',
      summary: 'Маршрут змінено',
    }],
    status: 'assigned',
  }, Date.parse(at)), 'confirm_assignment_review');
  assert.equal(getLogistAssignmentAction({
    ...base,
    assignment: { status: 'confirmed' },
    attentionReasons: [
      {
        code: 'pickup_soon',
        detectedAt: at,
        details: null,
        resolvedAt: null,
        resolvedBy: null,
        source: 'system',
        summary: 'До подачі менше двох годин',
      },
      {
        code: 'order_changed',
        detectedAt: at,
        details: null,
        resolvedAt: null,
        resolvedBy: null,
        source: 'dispatcher',
        summary: 'Маршрут змінено',
      },
    ],
    status: 'assigned',
  }, Date.parse(at)), 'confirm_assignment_review');
  assert.equal(getLogistAssignmentAction({ ...base, status: 'in_progress' }, Date.parse(at)), 'report_in_progress_problem');
  assert.equal(getLogistAssignmentAction({ ...base, status: 'completed' }, Date.parse(at)), 'none');
});

test('only waiting and not-started assignments can enter the wizard', () => {
  assert.equal(canRunLogistAssignmentWizard(base), true);
  assert.equal(canRunLogistAssignmentWizard({ ...base, assignment: { status: 'scheduled' }, status: 'assigned' }), true);
  assert.equal(canRunLogistAssignmentWizard({ ...base, assignment: { status: 'confirmed' }, status: 'assigned' }), true);
  assert.equal(canRunLogistAssignmentWizard({ ...base, assignment: { status: 'pending_driver' }, status: 'assigned' }), false);
  assert.equal(canRunLogistAssignmentWizard({ ...base, status: 'in_progress' }), false);
});

test('a stale assignment version is refreshed but never mistaken for a safe replay', () => {
  assert.equal(isOrderVersionConflict({ code: 'ORDER_VERSION_CONFLICT' }), true);
  assert.equal(isOrderVersionConflict({ code: 'VERSION_CONFLICT' }), true);
  assert.equal(isOrderVersionConflict({ kind: 'conflict' }), true);
  assert.equal(isOrderVersionConflict({ code: 'VEHICLE_UNAVAILABLE', kind: 'validation' }), false);
});

test('every visible action has compact Ukrainian copy', () => {
  assert.equal(logistAssignmentActionCopy.start_assignment.label, 'Почати призначення');
  assert.equal(logistAssignmentActionCopy.change_assignment.label, 'Змінити призначення');
  assert.equal(logistAssignmentActionCopy.report_in_progress_problem.label, 'Повідомити про проблему');
});
