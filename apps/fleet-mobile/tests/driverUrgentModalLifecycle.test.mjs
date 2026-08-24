import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getUrgentTripForModal,
  isRemoteUrgentAssignmentCancellation,
  isUrgentModalVisible,
} from '../src/features/driver/driverUrgentModalLifecycle.ts';

const trip = {
  confirmationExpiresAt: '2026-08-16T10:00:00.000Z',
  id: 'trip-urgent-1',
  orderNumber: 'PF-2026-000004',
};

test('remote urgent removal retains the mounted modal through every close phase', () => {
  assert.equal(getUrgentTripForModal(trip, null, trip), trip);
  assert.equal(isUrgentModalVisible(trip, null, trip), true);

  // First render after polling: the new list no longer has the trip, but the
  // closing state is only being prepared. The previous trip must bridge it.
  assert.equal(getUrgentTripForModal(null, null, trip), trip);
  assert.equal(isUrgentModalVisible(null, null, trip), true);

  const preparedClose = { animationComplete: false, trip, visible: true };
  assert.equal(getUrgentTripForModal(null, preparedClose, null), trip);
  assert.equal(isUrgentModalVisible(null, preparedClose, null), true);

  const animatedClose = { ...preparedClose, visible: false };
  assert.equal(getUrgentTripForModal(null, animatedClose, null), trip);
  assert.equal(isUrgentModalVisible(null, animatedClose, null), false);

  const completedClose = { ...animatedClose, animationComplete: true };
  assert.equal(getUrgentTripForModal(null, completedClose, null), null);
  assert.equal(isUrgentModalVisible(null, completedClose, null), false);
});

test('a local urgent decision may hide a still-stale pending projection', () => {
  const closing = { animationComplete: false, trip, visible: false };
  assert.equal(getUrgentTripForModal(trip, closing, trip), trip);
  assert.equal(isUrgentModalVisible(trip, closing, trip), false);
});

test('a reassigned urgent offer opens while the previous offer is closing', () => {
  const closing = { animationComplete: false, trip, visible: false };
  const reassignedTrip = { ...trip, id: 'trip-urgent-2' };

  assert.equal(getUrgentTripForModal(reassignedTrip, closing, trip), reassignedTrip);
  assert.equal(isUrgentModalVisible(reassignedTrip, closing, trip), true);
});

test('remote logist cancellation is distinguishable from local timeout or rejection', () => {
  assert.equal(
    isRemoteUrgentAssignmentCancellation(
      trip,
      { ...trip, status: 'cancelled' },
      false,
    ),
    true,
  );
  assert.equal(
    isRemoteUrgentAssignmentCancellation(
      trip,
      { ...trip, status: 'rejected' },
      false,
    ),
    false,
  );
  assert.equal(
    isRemoteUrgentAssignmentCancellation(
      trip,
      { ...trip, status: 'cancelled' },
      true,
    ),
    false,
  );
  assert.equal(
    isRemoteUrgentAssignmentCancellation(
      trip,
      null,
      false,
      Date.parse('2026-08-16T09:59:59.000Z'),
    ),
    true,
  );
  assert.equal(
    isRemoteUrgentAssignmentCancellation(
      trip,
      null,
      false,
      Date.parse('2026-08-16T10:00:01.000Z'),
    ),
    false,
  );
});
