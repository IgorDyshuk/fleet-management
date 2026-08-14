import assert from 'node:assert/strict';
import test from 'node:test';

import {
  clearLogistAssignmentDraft,
  createDefaultLogistAssignmentDraft,
  getCompanyRemainderMinor,
  getEstimatedEndAt,
  getLogistAssignmentDraft,
  parseMoneyToMinor,
  saveLogistAssignmentDraft,
} from '../src/features/logist/logistAssignmentConditionsModel.ts';

test('assignment conditions calculate the estimated end from the selected duration', () => {
  assert.equal(
    getEstimatedEndAt('2026-08-03T10:00:00.000Z', 90),
    '2026-08-03T11:30:00.000Z',
  );
});

test('assignment conditions parse positive executor payments and reject invalid values', () => {
  assert.equal(parseMoneyToMinor('1 600'), 160_000);
  assert.equal(parseMoneyToMinor('1600,50'), 160_050);
  assert.equal(parseMoneyToMinor('0'), null);
  assert.equal(parseMoneyToMinor('невідомо'), null);
});

test('company remainder is derived from client price and executor payment', () => {
  assert.equal(getCompanyRemainderMinor(240_000, 160_000), 80_000);
  assert.equal(getCompanyRemainderMinor(120_000, 160_000), -40_000);
});

test('assignment draft survives navigation and is cleared only by cancellation', () => {
  const orderId = 'conditions-order';
  clearLogistAssignmentDraft(orderId);
  assert.equal(getLogistAssignmentDraft(orderId), null);

  const draft = createDefaultLogistAssignmentDraft();
  saveLogistAssignmentDraft(orderId, { ...draft, selectedVehicleId: 'vehicle-12' });
  draft.durationMinutes = 30;

  assert.deepEqual(getLogistAssignmentDraft(orderId), {
    durationMinutes: 90,
    executorPaymentMinor: 160_000,
    paymentText: '1600',
    selectedVehicleId: 'vehicle-12',
  });

  clearLogistAssignmentDraft(orderId);
  assert.equal(getLogistAssignmentDraft(orderId), null);
});
