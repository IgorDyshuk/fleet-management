import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

// Execute the actual registered baseline, including its role and freshness checks.
const source = await readFile(new URL('../src/state/OrdersProvider.tsx', import.meta.url), 'utf8');
const start = source.indexOf("presentationLifecycle.register('orders', async () => {") + "presentationLifecycle.register('orders', async () => {".length;
const end = source.indexOf('  }), [currentUser, presentationLifecycle, store]);', start);
assert.ok(start > 0 && end > start);
const compiled = ts.transpileModule('exports.run = async () => {' + source.slice(start, end) + '};', {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function baseline(role, generation, options = {}) {
  const orders = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`order-${i}`, { id: `order-${i}`, version: 2 }]));
  let snapshot = { orderIds: Object.keys(orders), ordersById: orders, status: 'success', error: null, lastSuccessfulSyncAt: options.cold ? null : '2026-12-04' };
  const calls = { lists: [], details: [], freshDetails: [] };
  const ref = current => ({ current });
  const lifecycle = { generation };
  const scope = {
    currentUser: { role }, presentationLifecycle: lifecycle,
    store: {
      getSnapshot: () => snapshot,
      refreshNotificationBaseline: async input => {
        calls.lists.push(input);
        if (options.fail) snapshot = { ...snapshot, error: Error('offline') };
        if (options.interrupted) lifecycle.generation++;
      },
      getOrder: async id => { calls.details.push(id); },
      getFreshOrder: async id => { calls.freshDetails.push(id); },
    },
    notificationTimerRef: ref(null), notificationBaselineRef: ref({}),
    previousOrdersRef: ref(null), previousOrderIdsRef: ref(null),
    logistPickupSoonStateRef: ref(null), getLogistPickupSoonNotification: () => null,
  };
  const exports = {};
  new Function(...Object.keys(scope), 'exports', compiled)(...Object.values(scope), exports);
  return { run: exports.run, calls, scope };
}

test('admin startup and resume refresh lists without a request for each of 100 orders', async () => {
  for (const generation of [0, 1, 2]) {
    const b = baseline('admin', generation, { cold: generation === 0 });
    await b.run();
    assert.equal(b.calls.lists.length, 1);
    assert.deepEqual(b.calls.details, []);
    assert.deepEqual(b.calls.freshDetails, []);
    assert.equal(b.scope.previousOrderIdsRef.current.length, 100);
    assert.equal(b.scope.notificationBaselineRef.current, null);
    assert.equal(b.calls.lists[0].reuseInitialPending, generation === 0);
  }
});

test('logist and dispatcher retain canonical reads and dispatcher fresh resume semantics', async () => {
  for (const role of ['logist', 'dispatcher']) for (const generation of [0, 1]) {
    const b = baseline(role, generation, { cold: generation === 0 }); await b.run();
    assert.equal(b.calls.details.length, role === 'dispatcher' && generation > 0 ? 0 : 100);
    assert.equal(b.calls.freshDetails.length, role === 'dispatcher' && generation > 0 ? 100 : 0);
    assert.equal(b.calls.lists[0].reuseInitialPending, role === 'dispatcher' && generation === 0);
  }
});

test('admin still rejects failed or interrupted baselines and never reuses a cold read on resume', async () => {
  for (const options of [{ fail: true }, { interrupted: true }]) {
    const b = baseline('admin', 1, { ...options, cold: true });
    await assert.rejects(b.run());
    assert.equal(b.calls.lists[0].reuseInitialPending, false);
    assert.equal(b.scope.previousOrdersRef.current, null);
  }
});

test('driver workspace remains outside management order baselines', async () => {
  const b = baseline('driver', 0); await b.run();
  assert.deepEqual(b.calls.lists, []);
});
