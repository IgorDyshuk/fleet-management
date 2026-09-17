import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveCreateOrderAttempt } from '../src/features/dispatcher/createOrderAttempt.ts';

const payload = (overrides = {}) => ({
  clientPriceMinor: 125000,
  customerName: 'Марія Коваль',
  customerPhone: '+380671234567',
  deceasedWeightKg: 85,
  destinationAddress: 'Крематорій',
  dispatcherComment: null,
  operationType: 'mortuary_pickup',
  pickupAddress: 'вул. Лісова, 1',
  priority: 'planned',
  scheduledAt: '2026-08-04T10:00:00.000Z',
  serviceClass: 'standard',
  ...overrides,
});

test('the same create form retry keeps its idempotency key', () => {
  let sequence = 0;
  const createKey = () => `attempt-${++sequence}`;
  const first = resolveCreateOrderAttempt(null, payload(), createKey);
  const retry = resolveCreateOrderAttempt(first, payload(), createKey);

  assert.equal(retry, first);
  assert.equal(retry.idempotencyKey, 'attempt-1');
  assert.equal(sequence, 1);
});

test('editing the payload starts a new create attempt', () => {
  let sequence = 0;
  const createKey = () => `attempt-${++sequence}`;
  const first = resolveCreateOrderAttempt(null, payload(), createKey);
  const edited = resolveCreateOrderAttempt(
    first,
    payload({ destinationAddress: 'Інше кладовище' }),
    createKey,
  );

  assert.notEqual(edited.idempotencyKey, first.idempotencyKey);
  assert.equal(edited.idempotencyKey, 'attempt-2');
});

test('a newly mounted form starts a new attempt for identical data', () => {
  let sequence = 0;
  const createKey = () => `attempt-${++sequence}`;
  const firstScreen = resolveCreateOrderAttempt(null, payload(), createKey);
  const nextScreen = resolveCreateOrderAttempt(null, payload(), createKey);

  assert.notEqual(nextScreen.idempotencyKey, firstScreen.idempotencyKey);
});
