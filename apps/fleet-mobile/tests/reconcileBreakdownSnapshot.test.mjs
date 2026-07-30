import assert from 'node:assert/strict';
import test from 'node:test';

import { reconcileBreakdownSnapshot } from '../src/state/reconcileBreakdownSnapshot.ts';

test('breakdown fallback clears the active shift, preserves completed history and marks its vehicle as repair', () => {
  const completedShift = {
    driverId: 'driver-1',
    endedAt: '2026-07-28T10:10:00.000Z',
    endedByUserId: null,
    endReason: 'breakdown',
    id: 'shift-1',
    startedAt: '2026-07-28T10:00:00.000Z',
    status: 'completed',
    vehicleId: 'vehicle-1',
  };
  const result = reconcileBreakdownSnapshot(
    {
      shifts: [
        {
          ...completedShift,
          endedAt: null,
          endReason: null,
          status: 'active',
        },
      ],
      trips: [],
      users: [],
      vehicles: [
        {
          boardNumber: 'Mercedes',
          id: 'vehicle-1',
          model: 'Стандартний',
          operationalStatus: 'ready',
          plateNumber: 'AA 0001 AA',
          supportsStandard: true,
          supportsXl: false,
        },
      ],
    },
    completedShift,
  );

  assert.deepEqual(result.shifts, [completedShift]);
  assert.equal(result.vehicles[0].operationalStatus, 'repair');
});
