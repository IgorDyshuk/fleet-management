import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  MockResourceOrderHistoryService,
  PendingResourceOrderHistoryService,
} from '../src/services/resources/resourceOrderHistoryService.ts';
import { HttpResourceOrderHistoryService } from '../src/services/resources/httpResourceOrderHistoryService.ts';
import { mockOrderFixtures } from '../src/services/orders/mockOrderFixtures.ts';
import { MockOrdersService } from '../src/services/orders/mockOrdersService.ts';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(testDirectory, '../../..');
const readRepositoryFile = (path) => readFile(join(repositoryRoot, path), 'utf8');

class FakeTransport {
  constructor(responses) {
    this.requests = [];
    this.responses = [...responses];
  }

  async request(request) {
    this.requests.push(request);
    return this.responses.shift();
  }
}

const completedOrder = {
  completedAt: '2026-09-01T13:25:00.000Z',
  customerName: 'Наталія Шевченко',
  destinationAddress: 'Крематорій, вул. Байкова, 16',
  driver: { fullName: 'Олег Петренко', id: 'driver-1' },
  id: 'order-1',
  pickupAddress: 'вул. Антоновича, 21',
  publicNumber: 'PF-2026-001245',
  vehicle: {
    id: 'vehicle-1',
    name: 'Mercedes-Benz Sprinter',
    registrationNumber: 'AA 1020 ВК',
  },
};

const historyPage = ({ data, hasMore = false, nextCursor = null, totalCount = data.length }) => ({
  data,
  meta: {
    hasMore,
    nextCursor,
    requestId: 'request-1',
    totalCount,
  },
});

test('HTTP resource history maps one cursor page without reading the full history', async () => {
  const transport = new FakeTransport([
    historyPage({ data: [completedOrder], hasMore: true, nextCursor: 'cursor-2', totalCount: 2 }),
    historyPage({
      data: [{ ...completedOrder, id: 'order-2', publicNumber: 'PF-2026-001246' }],
    }),
  ]);
  const service = new HttpResourceOrderHistoryService(transport);

  const page = await service.listCompletedOrdersPageForVehicle(
    'vehicle / 1',
    { limit: 3 },
  );

  assert.equal(service.isAvailable, true);
  assert.deepEqual(page.items.map((item) => item.orderNumber), ['PF-2026-001245']);
  assert.deepEqual(page.items[0].driver, { id: 'driver-1', name: 'Олег Петренко' });
  assert.equal(page.hasMore, true);
  assert.equal(page.nextCursor, 'cursor-2');
  assert.equal(page.totalCount, 2);
  assert.equal(transport.requests.length, 1);
  const nextPage = await service.listCompletedOrdersPageForVehicle(
    'vehicle / 1',
    { cursor: page.nextCursor, limit: 50 },
  );
  assert.deepEqual(nextPage.items.map((item) => item.orderNumber), ['PF-2026-001246']);
  assert.deepEqual(transport.requests, [
    {
      authenticated: true,
      method: 'GET',
      path: '/api/v1/vehicles/vehicle%20%2F%201/completed-orders',
      query: { limit: 3 },
      responseMode: 'envelope',
    },
    {
      authenticated: true,
      method: 'GET',
      path: '/api/v1/vehicles/vehicle%20%2F%201/completed-orders',
      query: { cursor: 'cursor-2', limit: 50 },
      responseMode: 'envelope',
    },
  ]);
});

test('HTTP resource history uses the role-safe driver endpoint for logist', async () => {
  const adminTransport = new FakeTransport([historyPage({ data: [] })]);
  const logistTransport = new FakeTransport([historyPage({ data: [] })]);

  await new HttpResourceOrderHistoryService(adminTransport)
    .listCompletedOrdersPageForDriver('driver / 1', { limit: 3 });
  await new HttpResourceOrderHistoryService(logistTransport, { scope: 'logist' })
    .listCompletedOrdersPageForDriver('driver / 1', { limit: 3 });

  assert.equal(
    adminTransport.requests[0].path,
    '/api/v1/users/driver%20%2F%201/completed-orders',
  );
  assert.equal(
    logistTransport.requests[0].path,
    '/api/v1/logist/resources/drivers/driver%20%2F%201/completed-orders',
  );
});

test('HTTP resource history rejects incomplete response pages', async () => {
  const service = new HttpResourceOrderHistoryService(
    new FakeTransport([{ data: [], meta: { hasMore: true, nextCursor: null, requestId: 'request-1', totalCount: 1 } }]),
  );

  await assert.rejects(
    () => service.listCompletedOrdersPageForVehicle('vehicle-1', { limit: 3 }),
    (error) => error.code === 'RESOURCE_ORDER_HISTORY_RESPONSE_INVALID',
  );
});

test('HTTP resource history remains readable while an older backend omits total count', async () => {
  const service = new HttpResourceOrderHistoryService(
    new FakeTransport([{
      data: [completedOrder],
      meta: { hasMore: false, nextCursor: null, requestId: 'request-1' },
    }]),
  );

  const page = await service.listCompletedOrdersPageForVehicle('vehicle-1', { limit: 3 });

  assert.equal(page.totalCount, null);
  assert.equal(page.items.length, 1);
});

test('mock resource history keeps immutable completed-order snapshots for a board and driver', async () => {
  const ordersService = new MockOrdersService({ orders: mockOrderFixtures });
  const service = new MockResourceOrderHistoryService(ordersService);

  const [vehicleOrders, driverOrders] = await Promise.all([
    service.listCompletedOrdersPageForVehicle('admin-vehicle-01', { limit: 100 }),
    service.listCompletedOrdersPageForDriver('admin-worker-driver-1', { limit: 100 }),
  ]);

  assert.equal(service.isAvailable, true);
  assert.deepEqual(
    vehicleOrders.items.map((item) => item.orderNumber),
    ['PF-2026-01245'],
  );
  assert.deepEqual(
    driverOrders.items.map((item) => item.vehicle.registrationNumber),
    ['AA 1020 ВК'],
  );
  assert.equal(vehicleOrders.items[0].driver.name, 'Олег Петренко');
});

test('mock resource history returns independent cursor pages', async () => {
  const completedOrders = mockOrderFixtures.filter((order) => order.status === 'completed');
  const ordersService = new MockOrdersService({
    orders: [
      ...mockOrderFixtures,
      ...completedOrders.map((order, index) => ({
        ...order,
        id: `extra-completed-${index}`,
        orderNumber: `PF-EXTRA-${index}`,
        updatedAt: `2099-09-0${index + 2}T15:25:00.000Z`,
      })),
    ],
  });
  const service = new MockResourceOrderHistoryService(ordersService);

  const firstPage = await service.listCompletedOrdersPageForVehicle(
    'admin-vehicle-01',
    { limit: 1 },
  );
  const secondPage = await service.listCompletedOrdersPageForVehicle(
    'admin-vehicle-01',
    { cursor: firstPage.nextCursor, limit: 1 },
  );

  assert.equal(firstPage.items.length, 1);
  assert.equal(firstPage.hasMore, true);
  assert.equal(firstPage.totalCount, 2);
  assert.notEqual(firstPage.nextCursor, null);
  assert.equal(secondPage.items.length, 1);
  assert.notEqual(secondPage.items[0].id, firstPage.items[0].id);
});

test('mock resource history immediately reflects a trip completed in the live order scenario', async () => {
  const ordersService = new MockOrdersService({ orders: mockOrderFixtures });
  const service = new MockResourceOrderHistoryService(ordersService);

  await ordersService.synchronizeTripProgress('mock-order-1246', {
    completedAt: '2099-09-01T15:25:00.000Z',
    status: 'completed',
  });

  const [vehicleOrders, driverOrders] = await Promise.all([
    service.listCompletedOrdersPageForVehicle('admin-vehicle-01', { limit: 100 }),
    service.listCompletedOrdersPageForDriver('admin-worker-driver-1', { limit: 100 }),
  ]);

  assert.deepEqual(
    vehicleOrders.items.map((item) => item.orderNumber),
    ['PF-2026-01246', 'PF-2026-01245'],
  );
  assert.deepEqual(
    driverOrders.items.map((item) => item.orderNumber),
    ['PF-2026-01246', 'PF-2026-01245'],
  );
  assert.equal(vehicleOrders.items[0].driver.name, 'Олег Петренко');
  assert.equal(vehicleOrders.items[0].vehicle.registrationNumber, 'AA 1020 ВК');
});

test('shared mock history accepts a legacy completed projection and resolves the driver admin id', async () => {
  const completedOrder = mockOrderFixtures.find(
    (order) => order.id === 'mock-order-1245',
  );
  assert.ok(completedOrder);

  const service = new MockResourceOrderHistoryService({
    listOrders: async () => [{
      ...completedOrder,
      activeVehicleShift: {
        driver: { id: 'user-driver-1', name: 'Олег Петренко' },
        id: 'legacy-shift-1',
        startedAt: '2099-09-01T08:00:00.000Z',
      },
      completion: undefined,
      updatedAt: '2099-09-01T15:25:00.000Z',
    }],
    pollingIntervalMs: 1_000,
  });

  const [vehicleOrders, driverOrders] = await Promise.all([
    service.listCompletedOrdersPageForVehicle('admin-vehicle-01', { limit: 100 }),
    service.listCompletedOrdersPageForDriver('admin-worker-driver-1', { limit: 100 }),
  ]);

  assert.equal(service.pollingIntervalMs, 1_000);
  assert.deepEqual(vehicleOrders.items.map((item) => item.orderNumber), ['PF-2026-01245']);
  assert.deepEqual(driverOrders.items.map((item) => item.orderNumber), ['PF-2026-01245']);
  assert.equal(driverOrders.items[0].driver.id, 'admin-worker-driver-1');
  assert.equal(driverOrders.items[0].completedAt, '2099-09-01T15:25:00.000Z');
});

test('HTTP placeholder does not present local mock history as server data', async () => {
  const service = new PendingResourceOrderHistoryService();

  assert.equal(service.isAvailable, false);
  assert.deepEqual(
    await service.listCompletedOrdersPageForVehicle('admin-vehicle-01', { limit: 3 }),
    { hasMore: false, items: [], nextCursor: null, totalCount: 0 },
  );
});

test('vehicle and driver detail screens use the same live replaceable history service', async () => {
  const [hook, routes, userDetail, vehicleDetail] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/useResourceOrderHistory.ts'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminRouteScreens.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminUserDetailScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminVehicleDetailScreen.tsx'),
  ]);

  assert.ok(routes.includes('resourceOrderHistoryService={historyService}'));
  assert.ok(routes.includes('logistResourceOrderHistoryService'));
  assert.ok(userDetail.includes("pageSize: RESOURCE_COMPLETED_ORDERS_PREVIEW_LIMIT"));
  assert.ok(userDetail.includes('completedOrders.totalCount ??'));
  assert.ok(userDetail.includes('getCompletedOrdersPreview(completedOrders.items)'));
  assert.ok(userDetail.includes('resourceType="driver"'));
  assert.ok(vehicleDetail.includes("pageSize: RESOURCE_COMPLETED_ORDERS_PREVIEW_LIMIT"));
  assert.ok(vehicleDetail.includes('completedOrders.totalCount ??'));
  assert.ok(vehicleDetail.includes('getCompletedOrdersPreview(completedOrders.items)'));
  assert.ok(vehicleDetail.includes('resourceType="vehicle"'));
  assert.ok(userDetail.includes('void completedOrders.refresh()'));
  assert.ok(vehicleDetail.includes('void completedOrders.refresh()'));
  assert.ok(hook.includes('service.pollingIntervalMs'));
  assert.ok(hook.includes('setInterval'));
  assert.ok(hook.includes('loadMore'));
  assert.ok(hook.includes('pageSize'));
  assert.ok(hook.includes('requestGate.beginFirstPage()'));
  assert.ok(hook.includes('requestGate.beginLoadMore()'));
  assert.ok(hook.includes('requestGate.finish(requestToken)'));
  assert.ok(hook.includes('requestGate.invalidate()'));
});

test('HTTP composition provides scoped resource history adapters', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/services/composition/createAppServices.ts',
  );

  assert.ok(source.includes('HttpResourceOrderHistoryService'));
  assert.ok(source.includes('logistResourceOrderHistoryService'));
  assert.ok(source.includes("{ scope: 'logist' }"));
});
