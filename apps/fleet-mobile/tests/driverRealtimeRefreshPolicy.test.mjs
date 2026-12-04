import assert from 'node:assert/strict';
import test from 'node:test';
import { canRefreshDriverPlan } from '../src/state/driverRealtimeRefreshPolicy.ts';

const known = [{ kind: 'shift', id: 's', version: 2 }, { kind: 'vehicle', id: 'v', version: 3 }];
const batch = (resources, resync = false) => ({ resources, resync, types: ['order.updated'] });
const order = { kind: 'order', id: 'o', version: 4 };

test('ordinary order, trip and assignment changes need only a plan refresh', () => {
  for (const kind of ['order', 'driver_trip', 'trip', 'assignment']) {
    assert.equal(canRefreshDriverPlan(batch([{ ...order, kind }]), known), true);
  }
  assert.equal(canRefreshDriverPlan(batch([{ kind: 'order', id: 'unversioned' }]), []), true);
});

test('mixed batches can reuse non-plan data only when its versions are already known', () => {
  assert.equal(canRefreshDriverPlan(batch([order, ...known]), known), true);
  for (const resource of [
    { kind: 'shift', id: 's', version: 3 },
    { kind: 'vehicle', id: 'v', version: 4 },
    { kind: 'user', id: 'driver', version: 2 },
    { kind: 'shift', id: 'unknown', version: 1 },
    { kind: 'vehicle', id: 'v' },
    { kind: 'unknown', id: 'x', version: 1 },
  ]) assert.equal(canRefreshDriverPlan(batch([order, resource]), known), false);
});

test('resync and non-plan events keep full reconciliation', () => {
  assert.equal(canRefreshDriverPlan(batch([order], true), known), false);
  assert.equal(canRefreshDriverPlan(batch(known), known), false);
  assert.equal(canRefreshDriverPlan(batch([]), known), false);
});
