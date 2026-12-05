import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldRefreshVehicleRead } from '../src/features/admin/vehicleReadInvalidation.ts';

const batch = (...resources) => ({ resync: false, resources, types: [] });
const resource = (kind, id = 'other') => ({ kind, id, version: 2 });

test('only explicitly unrelated vehicle changes are skipped', () => {
  assert.equal(shouldRefreshVehicleRead(batch(resource('vehicle')), 'open-board'), false);
  assert.equal(shouldRefreshVehicleRead(batch(resource('vehicle', 'open-board')), 'open-board'), true);
  assert.equal(shouldRefreshVehicleRead(batch(resource('vehicle'), resource('vehicle', 'open-board')), 'open-board'), true);
});

test('orders, shifts, trips and users retain fallback even when batch names another board', () => {
  for (const kind of ['order', 'shift', 'user', 'trip', 'driver_trip']) {
    assert.equal(shouldRefreshVehicleRead(batch(resource(kind)), 'open-board'), true);
    assert.equal(shouldRefreshVehicleRead(batch(resource('vehicle'), resource(kind)), 'open-board'), true);
  }
});

test('resync always refreshes and irrelevant device events do not', () => {
  assert.equal(shouldRefreshVehicleRead({ ...batch(), resync: true }, 'open-board'), true);
  assert.equal(shouldRefreshVehicleRead(batch(resource('device')), 'open-board'), false);
});

test('shared realtime hook applies the predicate without suppressing resync or legacy ID matching', async () => {
  const { readFile } = await import('node:fs/promises');
  const { default: ts } = await import('typescript');
  const source = await readFile(new URL('../src/state/useRealtimeInvalidation.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const mount = (kinds, id, predicate) => {
    let receive, reads = 0;
    const deps = {
      react: { useRef: current => ({ current }), useEffect: fn => fn(), useCallback: fn => fn },
      'expo-router': { useFocusEffect: fn => fn() },
      './AppServicesProvider': { useAppServices: () => ({ realtime: { subscribe: fn => { receive = fn; return () => {}; } } }) },
      './ReadViewActivity': { useDeferredViewRefresh: fn => fn },
    };
    const exports = {};
    new Function('require', 'exports', compiled)(name => { assert.ok(name in deps); return deps[name]; }, exports);
    exports.useRealtimeInvalidation(kinds, () => { reads++; }, id, predicate);
    return { send: value => receive(value), count: () => reads };
  };
  const scoped = mount('vehicle,order', undefined, value => shouldRefreshVehicleRead(value, 'open-board'));
  await scoped.send(batch(resource('vehicle')));
  assert.equal(scoped.count(), 0);
  await scoped.send(batch(resource('vehicle', 'open-board')));
  await scoped.send(batch(resource('vehicle'), resource('order')));
  assert.equal(scoped.count(), 2);
  const blocked = mount('vehicle', undefined, () => false);
  await blocked.send({ ...batch(), resync: true });
  assert.equal(blocked.count(), 1);
  const legacy = mount('user', 'user-1');
  await legacy.send(batch(resource('user', 'user-2')));
  assert.equal(legacy.count(), 0);
  await legacy.send(batch(resource('user', 'user-1')));
  assert.equal(legacy.count(), 1);
});
