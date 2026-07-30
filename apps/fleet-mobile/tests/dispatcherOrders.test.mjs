import assert from 'node:assert/strict';
import test from 'node:test';

import { filterAndSortOrders, isOrderOverdue } from '../src/features/dispatcher/dispatcherOrdersModel.ts';
import { mockOrderFixtures } from '../src/services/orders/mockOrderFixtures.ts';
import { MockOrdersService } from '../src/services/orders/mockOrdersService.ts';

test('MockOrdersService exposes asynchronous cloned order data', async () => {
  const service = new MockOrdersService({ orders: mockOrderFixtures });
  const first = await service.listOrders();
  first[0].orderNumber = 'mutated';
  const second = await service.listOrders();

  assert.equal(second[0].orderNumber, mockOrderFixtures[0].orderNumber);
  assert.notEqual(first, second);
});

test('MockOrdersService loads detail by stable order id without financial leakage', async () => {
  const service = new MockOrdersService({ orders: mockOrderFixtures });
  const detail = await service.getOrder('mock-order-1248');

  assert.equal(detail.id, 'mock-order-1248');
  assert.equal(detail.orderNumber, 'PF-2026-01248');
  assert.equal(detail.clientPriceMinor, 1250000);
  assert.equal('executorPayments' in detail, false);
  await assert.rejects(() => service.getOrder('missing-order'), (error) => error.code === 'ORDER_NOT_FOUND');
});

test('dispatcher order selectors filter and sort without mutating source data', () => {
  const source = [...mockOrderFixtures].reverse();
  const result = filterAndSortOrders(source, 'waiting', 'PF-2026');

  assert.ok(result.length > 0);
  assert.ok(result.every((order) => ['created', 'waiting_logist'].includes(order.status)));
  assert.deepEqual(source.map((order) => order.id), [...mockOrderFixtures].reverse().map((order) => order.id));
  assert.equal(result[0].orderNumber, 'PF-2026-01248');
});

test('search matches order number, addresses and customer case-insensitively', () => {
  assert.equal(filterAndSortOrders(mockOrderFixtures, 'all', '  БАЙКОВА  ').length, 2);
  assert.equal(filterAndSortOrders(mockOrderFixtures, 'all', 'бондаренко')[0].id, 'mock-order-1248');
  assert.equal(filterAndSortOrders(mockOrderFixtures, 'all', 'no-match').length, 0);
});

test('planned non-terminal orders can be overdue without changing status', () => {
  const order = mockOrderFixtures.find((candidate) => candidate.id === 'mock-order-1243');
  assert.ok(order);
  assert.equal(isOrderOverdue(order, Date.now()), false);

  const overdue = { ...order, scheduledAt: '2020-01-01T10:00:00.000Z', status: 'assigned' };
  assert.equal(isOrderOverdue(overdue, Date.now()), true);
  assert.equal(overdue.status, 'assigned');
});

test('cards data keeps client price and executor payments outside the list model', () => {
  for (const order of mockOrderFixtures) {
    assert.equal('clientPrice' in order, false);
    assert.equal('executorPayments' in order, false);
    assert.equal('companyRemainder' in order, false);
    assert.ok(['standard', 'vip'].includes(order.serviceClass));
  }
});
