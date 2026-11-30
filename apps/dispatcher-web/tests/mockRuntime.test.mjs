import assert from 'node:assert/strict';
import test from 'node:test';
import { createDispatcherRuntime } from '../src/services/createDispatcherRuntime.ts';

test('mock runtime performs auth, order reads and writes without any network requests', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('Mock must not use HTTP'); };
  try {
    const app = createDispatcherRuntime({ apiMode: 'mock', apiBaseUrl: 'https://unused.example', apiTimeoutMs: 1000 });
    assert.equal(await app.session.restore(), null);
    const result = await app.session.signIn('+380671112204', 'DispatcherDemo2026!');
    assert.equal(result.status, 'authenticated');
    assert.equal((await app.session.checkAccess()).id, result.user.id);
    const orders = await app.orders.listOperationalOrders();
    const source = await app.orders.getOrder(orders[0].id);
    const operationTypes = await app.orders.listOperationTypes();
    const created = await app.orders.createOrder({
      priority: 'planned', serviceClass: 'standard', operationType: operationTypes[0].code,
      scheduledAt: new Date(Date.now() + 86_400_000).toISOString(), customerName: 'Local Client', customerPhone: '+380671234567',
      pickupAddress: 'Local Pickup', destinationAddress: 'Local Destination', clientPriceMinor: 10000, deceasedWeightKg: 80,
      dispatcherComment: 'Local only', idempotencyKey: 'mock-runtime-create',
    });
    assert.equal(created.dispatcherName, 'Марія Кравченко');
    assert.ok((await app.orders.listOperationalOrders()).some((order) => order.id === created.id));
    assert.ok((await app.orders.listOrderHistoryPage(source.id)).items.length);
    assert.ok((await app.orders.listTerminalOrdersPage({ status: 'completed', limit: 50 })).items.length);
    await app.session.signOut();
    assert.equal(await app.session.restore(), null);
    assert.equal(calls, 0);
  } finally { globalThis.fetch = originalFetch; }
});
