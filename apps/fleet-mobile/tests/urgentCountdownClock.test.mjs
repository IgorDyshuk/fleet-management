import assert from 'node:assert/strict';
import test from 'node:test';
import { getUrgentCountdownFrame } from '../src/features/driver/urgentCountdownClock.ts';

test('countdown ticks align to the deadline rather than component mount time', () => {
  assert.deepEqual(getUrgentCountdownFrame(10_750, 3_000), { secondsLeft: 8, nextTickInMs: 750 });
  assert.deepEqual(getUrgentCountdownFrame(10_750, 3_750), { secondsLeft: 7, nextTickInMs: 1_000 });
});
test('delayed ticks skip missed seconds and recover the original phase', () => {
  assert.deepEqual(getUrgentCountdownFrame(10_750, 6_093), { secondsLeft: 5, nextTickInMs: 657 });
  assert.deepEqual(getUrgentCountdownFrame(10_750, 6_750), { secondsLeft: 4, nextTickInMs: 1_000 });
  assert.deepEqual(getUrgentCountdownFrame(10_750, 10_750), { secondsLeft: 0, nextTickInMs: null });
  assert.deepEqual(getUrgentCountdownFrame(10_750, 20_000), { secondsLeft: 0, nextTickInMs: null });
});
