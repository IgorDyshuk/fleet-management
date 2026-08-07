import assert from 'node:assert/strict';
import test from 'node:test';

import { isConfirmedUrgentAssignment } from '../src/features/logist/logistUrgentAcceptedModel.ts';
import { getLatestUrgentResponseReason, isUrgentResponseOrder } from '../src/features/logist/logistUrgentResponseModel.ts';
import { formatUrgentWaitingCountdown, getUrgentWaitingSeconds, isPendingUrgentAssignment } from '../src/features/logist/logistUrgentWaitingModel.ts';

const pending = { assignedVehicle: { boardNumber: 'Борт 12', id: 'vehicle-12', model: 'Mercedes', plateNumber: 'AA 1204 КХ' }, assignment: { confirmationExpiresAt: '2026-08-06T10:05:00.000Z', status: 'pending_driver' }, priority: 'urgent', status: 'assigned' };

test('urgent waiting is available only for a pending urgent board assignment', () => {
  assert.equal(isPendingUrgentAssignment(pending), true);
  assert.equal(isPendingUrgentAssignment({ ...pending, priority: 'planned' }), false);
  assert.equal(isPendingUrgentAssignment({ ...pending, assignment: { ...pending.assignment, status: 'scheduled' } }), false);
  assert.equal(isPendingUrgentAssignment({ ...pending, assignedVehicle: null }), false);
});

test('urgent waiting countdown is calculated from an absolute deadline', () => {
  assert.equal(getUrgentWaitingSeconds('2026-08-06T10:05:00.000Z', Date.parse('2026-08-06T10:00:01.000Z')), 299);
  assert.equal(getUrgentWaitingSeconds('2026-08-06T10:05:00.000Z', Date.parse('2026-08-06T10:06:00.000Z')), 0);
  assert.equal(formatUrgentWaitingCountdown(299), '04:59');
  assert.equal(formatUrgentWaitingCountdown(0), '00:00');
});

test('urgent accepted screen is available only after driver confirmation', () => {
  const confirmed = {
    ...pending,
    assignment: { ...pending.assignment, confirmationExpiresAt: null, status: 'confirmed' },
  };

  assert.equal(isConfirmedUrgentAssignment(confirmed), true);
  assert.equal(isConfirmedUrgentAssignment(pending), false);
  assert.equal(isConfirmedUrgentAssignment({ ...confirmed, status: 'in_progress' }), false);
  assert.equal(isConfirmedUrgentAssignment({ ...confirmed, assignedVehicle: null }), false);
});

test('urgent response accepts only queued orders with a current driver decision reason', () => {
  const response = {
    ...pending,
    assignedVehicle: null,
    assignment: { ...pending.assignment, status: 'cancelled' },
    attentionReasons: [{ code: 'driver_rejected', detectedAt: '2026-08-06T10:06:00.000Z', resolvedAt: null, summary: 'Водій відмовився: Не встигає до часу подачі' }],
    status: 'waiting_logist',
  };
  assert.equal(isUrgentResponseOrder(response), true);
  assert.equal(getLatestUrgentResponseReason(response)?.code, 'driver_rejected');
  assert.equal(isUrgentResponseOrder({ ...response, attentionReasons: [] }), false);
  assert.equal(isUrgentResponseOrder({ ...response, status: 'assigned' }), false);
});

test('urgent response keeps only the newest active attention reason for every refusal outcome', () => {
  const base = {
    ...pending,
    assignedVehicle: null,
    assignment: { ...pending.assignment, status: 'cancelled' },
    status: 'waiting_logist',
  };
  for (const code of ['driver_confirmation_timeout', 'manual_attention', 'resource_unavailable']) {
    const order = {
      ...base,
      attentionReasons: [
        { code: 'driver_rejected', detectedAt: '2026-08-06T10:06:00.000Z', resolvedAt: '2026-08-06T10:07:00.000Z', summary: 'Стара причина' },
        { code, detectedAt: '2026-08-06T10:08:00.000Z', resolvedAt: null, summary: `Актуальна причина ${code}` },
      ],
    };
    assert.equal(isUrgentResponseOrder(order), true);
    assert.equal(getLatestUrgentResponseReason(order)?.code, code);
  }
  const withTwoActive = {
    ...base,
    attentionReasons: [
      { code: 'driver_rejected', detectedAt: '2026-08-06T10:06:00.000Z', resolvedAt: null, summary: 'Попередня причина' },
      { code: 'manual_attention', detectedAt: '2026-08-06T10:09:00.000Z', resolvedAt: null, summary: 'Остання причина' },
    ],
  };
  assert.equal(getLatestUrgentResponseReason(withTwoActive)?.summary, 'Остання причина');
});
