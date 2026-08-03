import assert from 'node:assert/strict';
import test from 'node:test';

import { getOrderCurrentDriver } from '../src/services/orders/ordersModel.ts';
import { mockOrderFixtures } from '../src/services/orders/mockOrderFixtures.ts';
import { MockOrdersService } from '../src/services/orders/mockOrdersService.ts';

test('order execution belongs to the board and current driver is derived from its active shift', () => {
  const inProgress = mockOrderFixtures.find((order) => order.id === 'mock-order-1246');
  const scheduled = mockOrderFixtures.find((order) => order.id === 'mock-order-1247');

  assert.ok(inProgress?.assignment);
  assert.equal(inProgress.assignment.orderId, inProgress.id);
  assert.equal(inProgress.assignment.vehicleId, inProgress.assignedVehicle?.id);
  assert.equal('driverId' in inProgress.assignment, false);
  assert.deepEqual(getOrderCurrentDriver(inProgress), {
    id: 'admin-worker-driver-1',
    name: 'Олег Петренко',
  });

  assert.ok(scheduled?.assignment);
  assert.equal(scheduled.assignment.status, 'scheduled');
  assert.equal(scheduled.activeVehicleShift, null);
  assert.equal(getOrderCurrentDriver(scheduled), null);
});

test('mock logistics contexts cover assignment, stages, attention and versions', () => {
  const overdue = mockOrderFixtures.find((order) => order.id === 'mock-order-1242');
  const soon = mockOrderFixtures.find((order) => order.id === 'mock-order-1241');
  const completed = mockOrderFixtures.find((order) => order.id === 'mock-order-1245');

  assert.deepEqual(overdue?.attentionReasons?.map((reason) => reason.code), ['pickup_overdue']);
  assert.deepEqual(soon?.attentionReasons?.map((reason) => reason.code), ['pickup_soon']);
  assert.equal(completed?.assignment?.status, 'completed');
  assert.equal(completed?.tripStage, 'completed');
  assert.ok(mockOrderFixtures.every((order) => typeof order.version === 'number'));
});

test('MockOrdersService does not expose mutable nested assignment contexts', async () => {
  const service = new MockOrdersService({ orders: mockOrderFixtures });
  const [inProgress] = (await service.listOrders()).filter(
    (order) => order.id === 'mock-order-1246',
  );
  const [overdue] = (await service.listOrders()).filter(
    (order) => order.id === 'mock-order-1242',
  );

  inProgress.assignment.vehicleId = 'mutated-vehicle';
  inProgress.assignedVehicle.boardNumber = 'Змінений борт';
  inProgress.activeVehicleShift.driver.name = 'Змінений водій';
  overdue.attentionReasons[0].details.overdueMinutes = 0;

  const freshInProgress = await service.getOrder('mock-order-1246');
  const freshOverdue = await service.getOrder('mock-order-1242');

  assert.equal(freshInProgress.assignment.vehicleId, 'admin-vehicle-01');
  assert.equal(freshInProgress.assignedVehicle.boardNumber, 'Борт 01');
  assert.equal(getOrderCurrentDriver(freshInProgress)?.name, 'Олег Петренко');
  assert.equal(freshOverdue.attentionReasons?.[0].details?.overdueMinutes, 45);
});

test('new mock orders begin unassigned and contain the board-based model defaults', async () => {
  const service = new MockOrdersService({
    now: () => '2026-08-03T08:15:00.000Z',
    orders: mockOrderFixtures,
  });
  const created = await service.createOrder({
    clientPriceMinor: 145000,
    customerName: 'Марія Коваль',
    customerPhone: '+380501112233',
    deceasedWeightKg: 92,
    destinationAddress: 'Київський крематорій, вул. Байкова, 16',
    operationType: 'mortuary_pickup',
    pickupAddress: 'вул. Саксаганського, 20, Київ',
    priority: 'urgent',
    scheduledAt: '2026-08-03T08:30:00.000Z',
    serviceClass: 'standard',
  });

  assert.equal(created.assignment, null);
  assert.equal(created.assignedVehicle, null);
  assert.equal(created.activeVehicleShift, null);
  assert.equal(created.tripStage, null);
  assert.deepEqual(created.attentionReasons, []);
  assert.equal(created.version, 1);
});
