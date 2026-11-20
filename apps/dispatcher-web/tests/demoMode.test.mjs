import assert from 'node:assert/strict';
import test from 'node:test';
import { createReadOnlyOrders } from '../src/features/workspace/readOnlyOrders.ts';
import { readRoute, routeHash } from '../src/features/workspace/workspaceRoute.ts';
import { filterAndSortOrders } from '../../fleet-mobile/src/features/dispatcher/dispatcherOrdersModel.ts';

test('dispatcher preview exposes reads without operational mutation capabilities', async () => {
  const service = createReadOnlyOrders();
  assert.equal(service.createOrder, undefined);
  assert.equal(service.updateOrder, undefined);
  assert.equal(service.assignVehicle, undefined);
  assert.equal(service.cancelOrder, undefined);
  const orders = await service.listOperationalOrders();
  assert.ok(orders.length > 0);
  assert.ok(orders.every((order) => !['completed', 'cancelled'].includes(order.status)));
  const detail = await service.getOrder(orders[0].id);
  assert.equal(detail.id, orders[0].id);
  assert.ok(detail.customerPhone);
  assert.ok(['standard', 'vip'].includes(detail.serviceClass));
});

test('archive pagination returns each terminal order exactly once and search is scoped', async () => {
  const service = createReadOnlyOrders();
  for (const status of ['completed', 'cancelled']) {
    let cursor = null;
    const ids = [];
    let pages = 0;
    do {
      const page = await service.listTerminalOrdersPage({ status, limit: 1, cursor });
      pages += 1;
      assert.ok(pages < 50, 'cursor must terminate');
      assert.ok(page.items.every((order) => order.status === status));
      ids.push(...page.items.map((order) => order.id));
      cursor = page.hasMore ? page.nextCursor : null;
      if (page.hasMore) assert.ok(cursor);
    } while (cursor);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(ids.length > 0);
    const detail = await service.getOrder(ids[0]);
    const search = await service.listTerminalOrdersPage({ status, limit: 50, search: detail.orderNumber });
    assert.ok(search.items.some((order) => order.id === detail.id));
  }
});

test('details and history stay bound to selected order; missing id is not another order', async () => {
  const service = createReadOnlyOrders();
  const orders = await service.listOperationalOrders();
  for (const order of orders.slice(0, 2)) {
    const page = await service.listOrderHistoryPage(order.id, { limit: 50 });
    assert.ok(page.items.length > 0);
    assert.ok(page.items.every((entry) => entry.orderId === order.id));
  }
  await assert.rejects(() => service.getOrder('missing-order'), { code: 'ORDER_NOT_FOUND' });
});

test('mobile filtering preserves separate pending-driver context and performs Ukrainian search', async () => {
  const service = createReadOnlyOrders();
  const orders = await service.listOperationalOrders();
  const assigned = filterAndSortOrders(orders, 'assigned', '');
  assert.ok(assigned.length > 0);
  assert.ok(assigned.every((order) => order.status === 'assigned'));
  const sample = orders.find((order) => order.customerName);
  const found = filterAndSortOrders(orders, 'all', sample.customerName.toLocaleUpperCase('uk-UA'));
  assert.ok(found.some((order) => order.id === sample.id));
  assert.deepEqual(filterAndSortOrders(orders, 'all', 'немає такого замовлення xyz'), []);
});

test('deep links preserve selected order, history, Unicode query and filter across navigation', () => {
  const route = { page: 'orders', orderId: 'id/with?symbols', filter: 'assigned', query: 'Київ & клієнт', tab: 'history' };
  assert.deepEqual(readRoute(routeHash(route)), route);
  assert.deepEqual(readRoute(routeHash({ ...route, page: 'account' })), { ...route, page: 'account' });
  assert.equal(readRoute('#/orders?filter=admin&tab=unknown').filter, 'all');
  assert.equal(readRoute('#/orders?tab=unknown').tab, 'details');
});


test('visual history showcase covers all event types and roles with stable paginated versions', async () => {
  const service = createReadOnlyOrders();
  const id = 'mock-order-1253';
  const entries = [];
  let cursor = null;
  do {
    const page = await service.listOrderHistoryPage(id, { limit: 3, cursor });
    entries.push(...page.items);
    cursor = page.hasMore ? page.nextCursor : null;
  } while (cursor);
  assert.ok(entries.length >= 30);
  assert.equal(new Set(entries.map((entry) => entry.id)).size, entries.length);
  assert.deepEqual(new Set(entries.map((entry) => entry.type)), new Set(['created', 'updated', 'status_changed', 'trip_stage_changed']));
  assert.deepEqual(new Set(entries.map((entry) => entry.actor.role)), new Set(['dispatcher', 'logist', 'driver', 'admin', 'system']));
  const detail = await service.getOrder(id);
  assert.equal(entries[0].versionAfter, detail.version);
  const list = await service.listOperationalOrders();
  assert.equal(list.find((order) => order.id === id).version, detail.version);
  assert.ok(entries.every((entry) => entry.orderId === id && Date.parse(entry.occurredAt) <= Date.now()));
});
