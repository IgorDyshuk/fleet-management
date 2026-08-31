import assert from 'node:assert/strict';
import test from 'node:test';

import {
  clearDriverPlannedAssignmentModalIntent,
  requestDriverPlannedAssignmentModal,
  subscribeToDriverPlannedAssignmentModal,
} from '../src/features/driver/driverPlannedAssignmentIntent.ts';

test('a planned-trip intent waits for the driver workspace to subscribe', async () => {
  clearDriverPlannedAssignmentModalIntent();
  requestDriverPlannedAssignmentModal('trip-1');
  const received = [];
  const unsubscribe = subscribeToDriverPlannedAssignmentModal((tripId) => received.push(tripId));

  await new Promise((resolve) => setTimeout(resolve, 1));
  unsubscribe();

  assert.deepEqual(received, ['trip-1']);
});

test('a mounted driver workspace opens the requested trip immediately', () => {
  clearDriverPlannedAssignmentModalIntent();
  const received = [];
  const unsubscribe = subscribeToDriverPlannedAssignmentModal((tripId) => received.push(tripId));

  requestDriverPlannedAssignmentModal('trip-2');
  unsubscribe();

  assert.deepEqual(received, ['trip-2']);
});

test('clearing an intent prevents it from leaking into another driver session', async () => {
  clearDriverPlannedAssignmentModalIntent();
  requestDriverPlannedAssignmentModal('trip-3');
  clearDriverPlannedAssignmentModalIntent();
  const received = [];
  const unsubscribe = subscribeToDriverPlannedAssignmentModal((tripId) => received.push(tripId));

  await new Promise((resolve) => setTimeout(resolve, 1));
  unsubscribe();

  assert.deepEqual(received, []);
});
