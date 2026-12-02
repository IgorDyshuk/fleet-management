import assert from 'node:assert/strict';
import test from 'node:test';
import { VehicleHistoryStore } from '../src/features/admin/VehicleHistoryStore.ts';

const data = { shiftHistory: [{ id: 'shift' }], maintenanceHistory: [{ id: 'repair' }], lifecycleHistory: [{ id: 'event' }] };
function harness() {
  const calls = [];
  const service = Object.fromEntries([
    ['listVehicleShiftHistory', 'shiftHistory'],
    ['listVehicleMaintenanceHistory', 'maintenanceHistory'],
    ['listVehicleLifecycleHistory', 'lifecycleHistory'],
  ].map(([method, field]) => [method, async id => { calls.push([method, id]); return data[field]; }]));
  service.getVehicle = () => assert.fail('history must not read the vehicle card');
  return { calls, service, store: new VehicleHistoryStore(service) };
}

test('full history reuses the complete card snapshot without HTTP requests', async () => {
  const { store, calls } = harness();
  store.seed('a', data, store.getRevision('a'));
  await store.ensureLoaded('a');
  await store.ensureLoaded('a');
  assert.equal(store.getEntry('a').data, data);
  assert.deepEqual(calls, []);
});

test('direct entry fetches three histories once and shares overlapping reads', async () => {
  const { store, calls } = harness();
  await Promise.all([store.ensureLoaded('a'), store.ensureLoaded('a')]);
  assert.equal(calls.length, 3);
  assert.deepEqual(store.getEntry('a').data, data);
  await store.ensureLoaded('a');
  assert.equal(calls.length, 3);
});

test('refresh reloads histories, invalidation targets the correct vehicle', async () => {
  const { store, calls } = harness();
  store.seed('a', data, 0);
  store.seed('b', data, 0);
  store.invalidate('a');
  await store.ensureLoaded('b');
  assert.equal(calls.length, 0);
  await store.ensureLoaded('a');
  await store.refresh('a');
  assert.equal(calls.length, 6);
  assert.equal(store.getEntry('b').data, data);
});

test('resync invalidates all cached boards, old detail responses cannot reseed them', async () => {
  const { store, calls } = harness();
  store.seed('a', data, 0);
  store.seed('b', data, 0);
  store.invalidate();
  store.seed('a', { ...data, shiftHistory: [] }, 0);
  assert.equal(store.getEntry('a').stale, true);
  await Promise.all([store.ensureLoaded('a'), store.ensureLoaded('b')]);
  assert.equal(calls.length, 6);
});

test('event during an outstanding read triggers a fresh reconciliation without parallel duplicates', async () => {
  const { store, service } = harness();
  const reads = [];
  service.listVehicleShiftHistory = () => new Promise(resolve => reads.push(resolve));
  const pending = store.ensureLoaded('a');
  store.invalidate('a');
  const second = store.ensureLoaded('a');
  assert.equal(pending, second);
  assert.equal(reads.length, 1);
  reads[0]([{ id: 'old' }]);
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.equal(reads.length, 2);
  assert.equal(store.getEntry('a').data, null);
  reads[1]([{ id: 'new' }]);
  await pending;
  assert.deepEqual(store.getEntry('a').data.shiftHistory, [{ id: 'new' }]);
});

test('background invalidation does not launch a retry; foreground reads fresh histories', async () => {
  const { store, calls, service } = harness();
  let resolveShift;
  service.listVehicleShiftHistory = () => new Promise(resolve => { resolveShift = resolve; });
  const pending = store.ensureLoaded('a');
  store.setForeground(false);
  store.invalidate();
  resolveShift([]);
  await pending;
  assert.equal(store.getEntry('a').stale, true);
  assert.equal(store.getEntry('a').loading, false);
  await store.ensureLoaded('a');
  assert.equal(calls.length, 2);
  store.setForeground(true);
  const resumed = store.ensureLoaded('a');
  resolveShift(data.shiftHistory);
  await resumed;
  assert.equal(calls.length, 4);
  assert.equal(store.getEntry('a').stale, false);
});

test('failed reads keep cached data and can retry without a request loop', async () => {
  const { store, service, calls } = harness();
  store.seed('a', data, 0);
  service.listVehicleShiftHistory = async () => { throw new Error('offline'); };
  await store.refresh('a');
  assert.equal(store.getEntry('a').data, data);
  assert.equal(store.getEntry('a').error.message, 'offline');
  assert.equal(store.getEntry('a').loading, false);
  assert.equal(calls.length, 2);
  service.listVehicleShiftHistory = async () => [];
  await store.refresh('a');
  assert.equal(store.getEntry('a').error, null);
  assert.equal(store.getEntry('a').stale, false);
});
