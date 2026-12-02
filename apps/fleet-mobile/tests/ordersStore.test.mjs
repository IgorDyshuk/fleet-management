import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import test from 'node:test';

import { OrdersStore } from '../src/state/OrdersStore.ts';
import {
  groupLogistQueueOrders,
} from '../src/features/logist/logistQueueModel.ts';
import {
  isPendingUrgentWorkOrder,
} from '../src/features/logist/logistWorkModel.ts';

const listOrder = (overrides = {}) => ({
  createdAt: '2026-08-03T08:00:00.000Z',
  customerName: 'Ірина Бондаренко',
  destinationAddress: 'Київський крематорій',
  id: 'order-1',
  operationType: 'mortuary_pickup',
  orderNumber: 'PF-2026-00001',
  pickupAddress: 'вул. Велика Васильківська, 102',
  priority: 'urgent',
  scheduledAt: '2026-08-03T10:00:00.000Z',
  serviceClass: 'standard',
  status: 'waiting_logist',
  version: 1,
  ...overrides,
});

const detailOrder = (overrides = {}) => ({
  ...listOrder(),
  clientPriceMinor: 125000,
  customerPhone: '+380671234567',
  dispatcherComment: 'Зателефонувати за 10 хвилин.',
  version: 2,
  ...overrides,
});

const deferred = () => {
  /** @type {(value: unknown) => void} */
  let resolve;
  const promise = new Promise((nextResolve) => {
    resolve = nextResolve;
  });
  return { promise, resolve };
};

test('logout clears both projections and late list/detail responses cannot restore them', async () => {
  const list = deferred();
  const detail = deferred();
  const store = new OrdersStore({
    listOrders: () => list.promise,
    getOrder: () => detail.promise,
  });
  store.applyOrder(detailOrder(), { isDetail: true });
  const pendingList = store.refresh('silent');
  const pendingDetail = store.getOrder('order-1');
  const rejectedDetail = assert.rejects(pendingDetail, /session is no longer active/);
  store.deactivate();
  assert.deepEqual(store.getSnapshot(), {
    detailsById: {}, error: null, lastSuccessfulSyncAt: null, orderIds: [], ordersById: {}, status: 'idle',
  });
  list.resolve([listOrder()]);
  detail.resolve(detailOrder());
  await Promise.all([pendingList, rejectedDetail]);
  assert.deepEqual(store.getSnapshot().ordersById, {});
  assert.deepEqual(store.getSnapshot().detailsById, {});
  assert.equal(store.getSnapshot().status, 'idle');
});

test('new account remains empty on network failure even when the old account responds later', async () => {
  const responseA = deferred();
  const accountA = new OrdersStore({ listOrders: () => responseA.promise });
  const pendingA = accountA.refresh();
  accountA.deactivate();
  const accountB = new OrdersStore({ listOrders: async () => { throw new Error('offline'); } });
  await accountB.ensureLoaded();
  responseA.resolve([listOrder()]);
  await pendingA;
  assert.equal(accountB.getSnapshot().status, 'error');
  assert.deepEqual(accountB.getSnapshot().ordersById, {});
  assert.deepEqual(accountA.getSnapshot().ordersById, {});
});

test('inactive store blocks refresh, commands and realtime writes', async () => {
  let calls = 0;
  const store = new OrdersStore({
    listOrders: async () => { calls++; return []; },
    cancelOrder: async () => { calls++; return detailOrder(); },
  });
  store.deactivate();
  await store.refresh('silent');
  await assert.rejects(store.cancelOrder('order-1', {}), /session is no longer active/);
  store.receiveRealtimeEvent({ type: 'order.created', order: detailOrder() });
  assert.equal(calls, 0);
  assert.deepEqual(store.getSnapshot().orderIds, []);
});

test('effect reactivation does not revive requests from the previous lifecycle', async () => {
  const detail = deferred();
  const mutation = deferred();
  const store = new OrdersStore({
    getOrder: () => detail.promise,
    cancelOrder: () => mutation.promise,
    listOrders: async () => [listOrder({ id: 'new-session-order' })],
  });
  const oldDetail = assert.rejects(store.getOrder('order-1'), /session is no longer active/);
  const oldMutation = assert.rejects(store.cancelOrder('order-1', {}), /session is no longer active/);
  store.deactivate();
  store.activate();
  await store.ensureLoaded();
  detail.resolve(detailOrder());
  mutation.resolve(detailOrder({ status: 'cancelled' }));
  await Promise.all([oldDetail, oldMutation]);
  assert.deepEqual(store.getSnapshot().orderIds, ['new-session-order']);
  assert.deepEqual(store.getSnapshot().detailsById, {});
});

test('OrdersStore normalizes list and detail projections under one order id', async () => {
  const service = {
    async createOrder() { throw new Error('not used'); },
    async getOrder() { return detailOrder(); },
    async listOrderHistory() { return []; },
    async listOrders() { return [listOrder()]; },
    async updateOrder() { throw new Error('not used'); },
  };
  const store = new OrdersStore(service);

  await store.refresh('loading');
  await store.getOrder('order-1');
  const snapshot = store.getSnapshot();

  assert.deepEqual(snapshot.orderIds, ['order-1']);
  assert.equal(snapshot.ordersById['order-1'].version, 2);
  assert.equal(snapshot.detailsById['order-1'].customerPhone, '+380671234567');
  assert.equal(snapshot.detailsById['order-1'].id, snapshot.ordersById['order-1'].id);
});

test('OrdersStore never lets a stale list response overwrite a newer mutation', async () => {
  const pendingList = deferred();
  const service = {
    async createOrder() { throw new Error('not used'); },
    async getOrder() { throw new Error('not used'); },
    async listOrderHistory() { return []; },
    listOrders() { return pendingList.promise; },
    async updateOrder() { return detailOrder({ customerName: 'Нове ім’я', version: 3 }); },
  };
  const store = new OrdersStore(service);
  const loading = store.refresh('loading');

  await store.updateOrder('order-1', { expectedVersion: 2 });
  pendingList.resolve([listOrder({ customerName: 'Старе ім’я', version: 2 })]);
  await loading;

  const snapshot = store.getSnapshot();
  assert.equal(snapshot.ordersById['order-1'].customerName, 'Нове ім’я');
  assert.equal(snapshot.ordersById['order-1'].version, 3);
  assert.equal(snapshot.detailsById['order-1'].version, 3);
});

test('OrdersStore coalesces overlapping silent refreshes into one request', async () => {
  const pendingList = deferred();
  let listOrdersCalls = 0;
  const store = new OrdersStore({
    listOrders() {
      listOrdersCalls += 1;
      return pendingList.promise;
    },
  });

  const first = store.refresh('silent');
  const second = store.refresh('silent');

  assert.equal(first, second);
  assert.equal(listOrdersCalls, 1);
  pendingList.resolve([listOrder()]);
  await first;
  await store.refresh('silent');
  assert.equal(listOrdersCalls, 2);
});

test('initial screen and cold notification baseline share the pending immediate list read', async () => {
  const pending = deferred(); let calls = 0;
  const store = new OrdersStore({ listOrders: () => { calls++; return pending.promise; } });
  const screen = store.refresh('loading');
  const baseline = store.refreshNotificationBaseline({ reuseInitialPending: true });
  const anotherReader = store.refresh('silent');
  assert.equal(calls, 1);
  assert.strictEqual(screen, anotherReader);
  pending.resolve([listOrder()]);
  await Promise.all([screen, baseline, anotherReader]);
  assert.equal(store.getSnapshot().status, 'success');
});

test('a fresh baseline waits for an old loading request, not only silent requests', async () => {
  const old = deferred(); let calls = 0;
  const store = new OrdersStore({ listOrders: () => ++calls === 1 ? old.promise : Promise.resolve([listOrder({ version: 3 })]) });
  const screen = store.refresh('loading');
  const baseline = store.refreshNotificationBaseline();
  assert.equal(calls, 1); old.resolve([listOrder()]);
  await Promise.all([screen, baseline]);
  assert.equal(calls, 2); assert.equal(store.getSnapshot().ordersById['order-1'].version, 3);
});

test('screen and realtime share concurrent canonical detail reads and apply one snapshot', async () => {
  const pending = deferred(); let calls = 0, publishes = 0;
  const store = new OrdersStore({ getOrder: () => { calls++; return pending.promise; } });
  store.subscribe(() => publishes++);
  const a = store.getOrder('order-1'), b = store.getOrder('order-1');
  assert.strictEqual(a, b); assert.equal(calls, 1);
  pending.resolve(detailOrder()); await Promise.all([a, b]);
  assert.equal(publishes, 1);
  await store.getOrder('order-1'); assert.equal(calls, 2);
});

test('failed canonical reads are not cached and a later event can retry', async () => {
  let calls = 0;
  const store = new OrdersStore({ getOrder: async () => { if (++calls === 1) throw new Error('offline'); return detailOrder(); } });
  await assert.rejects(store.getOrder('order-1'), /offline/);
  await store.getOrder('order-1'); assert.equal(calls, 2);
});

test('compact list versions do not pretend that detail-only fields were refreshed', async () => {
  let version = 2;
  const store = new OrdersStore({
    getOrder: async () => detailOrder({ version }),
    listOrders: async () => [listOrder({ version: 4 })],
  });
  await store.getOrder('order-1'); await store.refresh('silent');
  assert.equal(store.getSnapshot().detailsById['order-1'].version, 4);
  assert.equal(store.getCanonicalVersion('order-1'), 2);
  await assert.rejects(store.getOrderAtVersion('order-1', 4), /realtime event version/);
  version = 4; await store.getOrderAtVersion('order-1', 4);
  assert.equal(store.getCanonicalVersion('order-1'), 4);
});

test('a pre-event pending detail cannot silently acknowledge a newer event version', async () => {
  const pending = deferred(); let calls = 0;
  const store = new OrdersStore({ getOrder: () => ++calls === 1 ? pending.promise : Promise.resolve(detailOrder({ version: 3 })) });
  const old = store.getOrder('order-1');
  const eventRead = assert.rejects(store.getOrderAtVersion('order-1', 3), /realtime event version/);
  pending.resolve(detailOrder({ version: 2 })); await old; await eventRead;
  assert.equal((await store.getOrderAtVersion('order-1', 3)).version, 3);
  assert.equal(calls, 2);
});

test('resume detail baseline waits for the old detail then reads again', async () => {
  const old = deferred(); let calls = 0;
  const store = new OrdersStore({ getOrder: () => ++calls === 1 ? old.promise : Promise.resolve(detailOrder({ version: 4 })) });
  const first = store.getOrder('order-1');
  const fresh = store.getFreshOrder('order-1');
  assert.equal(calls, 1); old.resolve(detailOrder());
  await first; assert.equal((await fresh).version, 4); assert.equal(calls, 2);
});

test('an old session detail cannot clear the new session pending read', async () => {
  const old = deferred(), next = deferred(); let calls = 0;
  const store = new OrdersStore({ getOrder: () => ++calls === 1 ? old.promise : next.promise });
  const previous = assert.rejects(store.getOrder('order-1'), /session is no longer active/);
  store.deactivate(); store.activate();
  const current = store.getOrder('order-1');
  old.resolve(detailOrder()); await previous;
  assert.strictEqual(store.getOrder('order-1'), current);
  assert.equal(calls, 2);
  next.resolve(detailOrder({ version: 5 })); await current;
  assert.equal(store.getSnapshot().detailsById['order-1'].version, 5);
});

test('OrdersStore accepts newer realtime projections and rejects older duplicate data', () => {
  const service = {};
  const store = new OrdersStore(service);
  store.applyOrder(detailOrder({ version: 4 }), { isDetail: true });

  store.receiveRealtimeEvent({
    order: listOrder({ customerName: 'Застаріле ім’я', version: 3 }),
    type: 'order.updated',
  });
  store.receiveRealtimeEvent({
    order: listOrder({ customerName: 'Актуальне ім’я', version: 5 }),
    type: 'order.status_changed',
  });

  const snapshot = store.getSnapshot();
  assert.equal(snapshot.ordersById['order-1'].customerName, 'Актуальне ім’я');
  assert.equal(snapshot.ordersById['order-1'].version, 5);
  assert.equal(snapshot.detailsById['order-1'].version, 5);
  assert.equal(snapshot.detailsById['order-1'].customerName, 'Актуальне ім’я');
});

test('resume baseline waits for an old silent request then reads a fresh list without overlapping it', async () => {
  const oldList = deferred();
  const freshList = deferred();
  let calls = 0;
  const store = new OrdersStore({ listOrders: () => ++calls === 1 ? oldList.promise : freshList.promise });
  const oldPolling = store.refresh('silent');
  const baseline = store.refreshNotificationBaseline();
  assert.equal(calls, 1);
  oldList.resolve([listOrder()]);
  await oldPolling;
  await Promise.resolve();
  assert.equal(calls, 2);
  freshList.resolve([listOrder(), listOrder({ id: 'created-while-away' })]);
  await baseline;
  assert.deepEqual(store.getSnapshot().orderIds, ['order-1', 'created-while-away']);
});

test('OrdersStore merges the same management projection into list and detail views', () => {
  const store = new OrdersStore({});
  const projection = {
    ...detailOrder({ version: 4 }),
    activeVehicleShift: { driver: { id: 'driver-1', name: 'Олег Петренко' }, id: 'shift-1', startedAt: '2026-08-03T08:00:00.000Z' },
    assignedVehicle: { boardNumber: 'Борт 12', id: 'vehicle-12', model: 'Sprinter', plateNumber: 'AA 1020 BK' },
    attentionReasons: [{ code: 'order_changed', detectedAt: '2026-08-03T08:10:00.000Z', details: { changedFields: 'scheduledAt' }, resolvedAt: null, resolvedBy: null, source: 'dispatcher', summary: 'Критичні дані замовлення змінилися після призначення' }],
    financialPlan: { companyRemainderMinor: 1090000, plannedExecutorPaymentMinor: 160000, recordedAt: '2026-08-03T08:05:00.000Z', recordedBy: { id: 'logist-1', name: 'Логіст', role: 'logist' } },
    scheduledEndAt: '2026-08-03T17:20:00.000Z',
    tripStage: 'not_started',
  };

  store.receiveRealtimeEvent({ order: projection, type: 'order.updated' });
  const snapshot = store.getSnapshot();

  assert.equal(snapshot.ordersById['order-1'].financialPlan?.plannedExecutorPaymentMinor, 160000);
  assert.equal(snapshot.detailsById['order-1'].activeVehicleShift?.driver.name, 'Олег Петренко');
  assert.equal(snapshot.detailsById['order-1'].scheduledEndAt, '2026-08-03T17:20:00.000Z');
  assert.equal(snapshot.detailsById['order-1'].attentionReasons?.[0].code, 'order_changed');
});

test('OrdersStore keeps the last successful list when refresh fails', async () => {
  let shouldFail = false;
  const service = {
    async createOrder() { throw new Error('not used'); },
    async getOrder() { throw new Error('not used'); },
    async listOrderHistory() { return []; },
    async listOrders() {
      if (shouldFail) throw new Error('Network unavailable');
      return [listOrder()];
    },
    async updateOrder() { throw new Error('not used'); },
  };
  const store = new OrdersStore(service);

  await store.refresh('loading');
  const lastSuccessfulSyncAt = store.getSnapshot().lastSuccessfulSyncAt;
  shouldFail = true;
  await store.refresh('refreshing');

  const snapshot = store.getSnapshot();
  assert.equal(snapshot.status, 'success');
  assert.equal(snapshot.ordersById['order-1'].orderNumber, 'PF-2026-00001');
  assert.equal(snapshot.error?.message, 'Network unavailable');
  assert.ok(lastSuccessfulSyncAt);
  assert.equal(snapshot.lastSuccessfulSyncAt, lastSuccessfulSyncAt);
});

test('OrdersStore exposes an initial list failure without inventing a successful sync', async () => {
  const store = new OrdersStore({
    async listOrders() { throw new Error('Server unavailable'); },
  });

  await store.refresh('loading');

  const snapshot = store.getSnapshot();
  assert.equal(snapshot.status, 'error');
  assert.equal(snapshot.error?.message, 'Server unavailable');
  assert.equal(snapshot.lastSuccessfulSyncAt, null);
  assert.deepEqual(snapshot.orderIds, []);
});

test('OrdersStore marks an empty successful list as stale after a later failure', async () => {
  let shouldFail = false;
  const store = new OrdersStore({
    async listOrders() {
      if (shouldFail) throw new Error('Offline');
      return [];
    },
  });

  await store.refresh('loading');
  const lastSuccessfulSyncAt = store.getSnapshot().lastSuccessfulSyncAt;
  shouldFail = true;
  await store.refresh('silent');

  const snapshot = store.getSnapshot();
  assert.ok(lastSuccessfulSyncAt);
  assert.equal(snapshot.status, 'success');
  assert.equal(snapshot.error?.message, 'Offline');
  assert.equal(snapshot.lastSuccessfulSyncAt, lastSuccessfulSyncAt);
  assert.deepEqual(snapshot.orderIds, []);
});

test('OrdersStore keeps the stale-data error visible while a retry is in flight', async () => {
  const retry = deferred();
  let listCalls = 0;
  const store = new OrdersStore({
    listOrders() {
      listCalls += 1;
      if (listCalls === 1) return Promise.resolve([listOrder()]);
      if (listCalls === 2) return Promise.reject(new Error('Offline'));
      return retry.promise;
    },
  });

  await store.refresh('loading');
  await store.refresh('silent');
  const pendingRetry = store.refresh('refreshing');

  assert.equal(store.getSnapshot().status, 'refreshing');
  assert.equal(store.getSnapshot().error?.message, 'Offline');
  retry.resolve([listOrder({ version: 2 })]);
  await pendingRetry;
  assert.equal(store.getSnapshot().status, 'success');
  assert.equal(store.getSnapshot().error, null);
});

test('OrdersStore keeps an order in the queue when assignment confirmation is not canonical', async () => {
  const service = {
    async assignVehicle() { throw new Error('Assignment response is stale'); },
    async listOrders() { return [listOrder()]; },
  };
  const store = new OrdersStore(service);
  await store.refresh('loading');

  await assert.rejects(
    () => store.assignVehicle('order-1', { expectedVersion: 1 }),
    /Assignment response is stale/,
  );

  const snapshot = store.getSnapshot();
  assert.deepEqual(snapshot.orderIds, ['order-1']);
  assert.equal(snapshot.ordersById['order-1'].status, 'waiting_logist');
  assert.equal(snapshot.detailsById['order-1'], undefined);
});

test('canonical urgent assignment endings move a stale pending card from work to the queue', async () => {
  const pendingOrder = listOrder({
    assignment: { confirmationExpiresAt: '2026-08-03T10:05:00.000Z', status: 'pending_driver' },
    status: 'assigned',
    tripStage: 'pending_driver',
    version: 2,
  });
  for (const [code, source] of [
    ['driver_rejected', 'driver'],
    ['driver_confirmation_timeout', 'system'],
    ['resource_unavailable', 'system'],
  ]) {
    const resolvedOrder = detailOrder({
      assignment: { confirmationExpiresAt: null, status: 'cancelled' },
      attentionReasons: [{
        code,
        detectedAt: '2026-08-03T10:01:00.000Z',
        details: code === 'driver_rejected'
          ? { driverRejectionReason: 'cannot_arrive_on_time' }
          : null,
        resolvedAt: null,
        resolvedBy: null,
        source,
        summary: 'Призначення потребує дії логіста',
      }],
      status: 'waiting_logist',
      tripStage: null,
      version: 3,
    });
    const service = {
      async getOrder() { return resolvedOrder; },
      async listOrders() { return [pendingOrder]; },
    };
    const store = new OrdersStore(service);

    await store.refresh('loading');
    assert.equal(isPendingUrgentWorkOrder(store.getSnapshot().ordersById['order-1']), true);

    await store.getOrder('order-1');
    const current = store.getSnapshot().ordersById['order-1'];
    const queue = groupLogistQueueOrders([current]);

    assert.equal(isPendingUrgentWorkOrder(current), false);
    assert.equal(queue.attention.length, 1);
    assert.equal(queue.attention[0].attentionReason?.code, code);
  }
});

test('canonical driver acceptance keeps an urgent card in work', async () => {
  const pendingOrder = listOrder({
    assignment: { confirmationExpiresAt: '2026-08-03T10:05:00.000Z', status: 'pending_driver' },
    status: 'assigned',
    tripStage: 'pending_driver',
    version: 2,
  });
  const acceptedOrder = detailOrder({
    assignment: { confirmationExpiresAt: null, status: 'confirmed' },
    status: 'assigned',
    tripStage: 'not_started',
    version: 3,
  });
  const store = new OrdersStore({
    async getOrder() { return acceptedOrder; },
    async listOrders() { return [pendingOrder]; },
  });

  await store.refresh('loading');
  await store.getOrder('order-1');

  assert.equal(isPendingUrgentWorkOrder(store.getSnapshot().ordersById['order-1']), false);
  assert.equal(store.getSnapshot().ordersById['order-1'].status, 'assigned');
});

test('a terminal mutation immediately removes the order from operational ids but retains its open detail', async () => {
  const store = new OrdersStore({ listOrders: async () => [listOrder()] });
  store.applyOrder(detailOrder(), { isDetail: true });

  store.applyOrder(detailOrder({ status: 'completed', version: 3 }), { isDetail: true });

  const snapshot = store.getSnapshot();
  assert.deepEqual(snapshot.orderIds, []);
  assert.equal(snapshot.ordersById['order-1'].status, 'completed');
  assert.equal(snapshot.detailsById['order-1'].status, 'completed');
});

test('a list batch updates cached details without dropping detail-only fields', async () => {
  const store = new OrdersStore({
    async listOrders() {
      return [
        listOrder({ customerName: 'Оновлений клієнт 1', id: 'order-1', version: 3 }),
        listOrder({ customerName: 'Оновлений клієнт 2', id: 'order-2', version: 3 }),
      ];
    },
  });
  store.applyOrder(detailOrder({ customerPhone: '+380670000001', id: 'order-1' }), { isDetail: true });
  store.applyOrder(detailOrder({ customerPhone: '+380670000002', id: 'order-2' }), { isDetail: true });

  await store.refresh('loading');

  const snapshot = store.getSnapshot();
  assert.deepEqual(snapshot.orderIds, ['order-1', 'order-2']);
  assert.equal(snapshot.ordersById['order-1'].customerName, 'Оновлений клієнт 1');
  assert.equal(snapshot.detailsById['order-1'].customerName, 'Оновлений клієнт 1');
  assert.equal(snapshot.detailsById['order-1'].customerPhone, '+380670000001');
  assert.equal(snapshot.detailsById['order-2'].customerPhone, '+380670000002');
});

test('a list race preserves only the order written after the request began', async () => {
  const firstList = deferred();
  let listCalls = 0;
  const store = new OrdersStore({
    listOrders() {
      listCalls += 1;
      return listCalls === 1 ? firstList.promise : Promise.resolve([]);
    },
  });
  for (const id of ['order-1', 'order-2', 'order-3']) {
    store.applyOrder(detailOrder({ id }), { isDetail: true });
  }

  const pendingRefresh = store.refresh('loading');
  store.applyOrder(detailOrder({ customerName: 'Локальна зміна', id: 'order-1', version: 3 }), { isDetail: true });
  firstList.resolve([]);
  await pendingRefresh;

  let snapshot = store.getSnapshot();
  assert.deepEqual(snapshot.orderIds, ['order-1']);
  assert.deepEqual(Object.keys(snapshot.ordersById), ['order-1']);
  assert.deepEqual(Object.keys(snapshot.detailsById), ['order-1']);
  assert.equal(snapshot.ordersById['order-1'].customerName, 'Локальна зміна');

  await store.refresh('silent');
  snapshot = store.getSnapshot();
  assert.deepEqual(snapshot.orderIds, []);
  assert.deepEqual(snapshot.ordersById, {});
  assert.deepEqual(snapshot.detailsById, {});
});

test('a terminal write during a list request survives only until the next authoritative list', async () => {
  const staleList = deferred();
  let listCalls = 0;
  const store = new OrdersStore({
    listOrders() {
      listCalls += 1;
      return listCalls === 1 ? staleList.promise : Promise.resolve([]);
    },
  });
  store.applyOrder(detailOrder(), { isDetail: true });

  const pendingRefresh = store.refresh('loading');
  store.applyOrder(detailOrder({ status: 'completed', version: 3 }), { isDetail: true });
  staleList.resolve([]);
  await pendingRefresh;

  let snapshot = store.getSnapshot();
  assert.deepEqual(snapshot.orderIds, []);
  assert.equal(snapshot.ordersById['order-1'].status, 'completed');
  assert.equal(snapshot.detailsById['order-1'].status, 'completed');

  await store.refresh('silent');
  snapshot = store.getSnapshot();
  assert.deepEqual(snapshot.ordersById, {});
  assert.deepEqual(snapshot.detailsById, {});
});

test('duplicate rows in a list response produce one operational id and keep the newest projection', async () => {
  const store = new OrdersStore({
    async listOrders() {
      return [
        listOrder({ customerName: 'Перша версія', version: 1 }),
        listOrder({ customerName: 'Друга версія', version: 2 }),
        listOrder({ customerName: 'Застарілий дубль', version: 1 }),
      ];
    },
  });

  await store.refresh('loading');

  assert.deepEqual(store.getSnapshot().orderIds, ['order-1']);
  assert.equal(store.getSnapshot().ordersById['order-1'].customerName, 'Друга версія');
  assert.equal(store.getSnapshot().ordersById['order-1'].version, 2);
});

test('a 10000-order list batch stays within the linear cache-update budget', async (context) => {
  const makeOrders = (count) => Array.from({ length: count }, (_, index) => listOrder({
    id: `benchmark-order-${index}`,
    orderNumber: `PF-BENCH-${index}`,
  }));
  const measure = async (count) => {
    const orders = makeOrders(count);
    const store = new OrdersStore({ async listOrders() { return orders; } });
    const startedAt = performance.now();
    await store.refresh('loading');
    const elapsed = performance.now() - startedAt;
    assert.equal(store.getSnapshot().orderIds.length, count);
    return elapsed;
  };

  await measure(100);
  const oneThousandMs = await measure(1_000);
  const tenThousandMs = await measure(10_000);
  const ratio = tenThousandMs / Math.max(oneThousandMs, 0.1);
  context.diagnostic(
    `OrdersStore applyList: 1,000=${oneThousandMs.toFixed(2)}ms, 10,000=${tenThousandMs.toFixed(2)}ms, ratio=${ratio.toFixed(2)}`,
  );
  assert.ok(tenThousandMs < 5_000, `10,000 rows took ${tenThousandMs.toFixed(2)}ms`);
  assert.ok(ratio < 40, `10x larger batch grew ${ratio.toFixed(2)}x`);
});

test('order subscriptions distinguish passive detail reads from terminal writes', async () => {
  const terminal = detailOrder({ status: 'completed', version: 5 });
  const store = new OrdersStore({ getOrder: async () => terminal });
  const changes = [];
  store.subscribe(change => changes.push(change));
  await store.getOrder(terminal.id);
  assert.deepEqual(changes, [{ kind: 'detail_read', orderId: terminal.id }]);
  store.receiveRealtimeEvent({ order: { ...terminal, version: 6 }, type: 'order.updated' });
  assert.equal(changes[1], undefined);
  assert.equal(store.getSnapshot().detailsById[terminal.id].version, 6);
});
