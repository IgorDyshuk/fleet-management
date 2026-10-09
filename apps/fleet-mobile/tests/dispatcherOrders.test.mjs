import assert from 'node:assert/strict';
import test from 'node:test';

import { filterAndSortOrders, isOrderOverdue } from '../src/features/dispatcher/dispatcherOrdersModel.ts';
import { mockOrderFixtures } from '../src/services/orders/mockOrderFixtures.ts';
import { MockOrdersService } from '../src/services/orders/mockOrdersService.ts';
import { OrdersStore } from '../src/state/OrdersStore.ts';
import {
  formatDispatcherDateInput,
  formatDispatcherTimeInput,
} from '../src/features/dispatcher/dispatcherEditModel.ts';
import { formatExecutionInterval } from '../src/features/dispatcher/dispatcherExecutionIntervalModel.ts';
import {
  getDispatcherAssignmentContext,
  getDispatcherStatusLabel,
} from '../src/features/dispatcher/dispatcherOrdersModel.ts';

test('pending urgent cards show that the driver response is still pending', () => {
  const order = {
    activeVehicleShift: {
      driver: { id: 'driver-1', name: 'Test Driver 1' },
      id: 'shift-1',
      startedAt: '2026-08-05T16:00:00.000Z',
    },
    assignedVehicle: {
      boardNumber: 'Cadillac',
      id: 'vehicle-1',
      model: 'Cadillac',
      plateNumber: 'AA 3333 AA',
    },
    assignment: { status: 'pending_driver' },
    status: 'assigned',
    tripStage: 'pending_driver',
  };

  assert.equal(getDispatcherStatusLabel(order), 'Очікує відповіді водія');
  assert.equal(
    getDispatcherAssignmentContext(order),
    'Cadillac · Очікує відповіді водія',
  );
});

test('order details format one execution interval with an optional end time', () => {
  assert.equal(
    formatExecutionInterval('2026-08-10T06:30:00.000Z', '2026-08-10T08:00:00.000Z'),
    '09:30 — 11:00',
  );
  assert.equal(
    formatExecutionInterval('2026-08-10T06:30:00.000Z', null),
    '09:30',
  );
});

test('MockOrdersService exposes asynchronous cloned order data', async () => {
  const service = new MockOrdersService({ orders: mockOrderFixtures });
  const first = await service.listOrders();
  first[0].orderNumber = 'mutated';
  const second = await service.listOrders();

  assert.equal(second[0].orderNumber, mockOrderFixtures[0].orderNumber);
  assert.notEqual(first, second);
});

test('MockOrdersService separates operational orders and walks a 1000-row terminal archive without gaps', async () => {
  const base = mockOrderFixtures[0];
  const completed = Array.from({ length: 1_000 }, (_, index) => ({
    ...base,
    customerName: index % 2 === 0 ? `Клієнт пошуку ${index}` : `Клієнт ${index}`,
    id: `completed-${String(index).padStart(4, '0')}`,
    orderNumber: `PF-ARCHIVE-${String(index).padStart(4, '0')}`,
    status: 'completed',
    updatedAt: new Date(Date.UTC(2026, 7, 30, 0, 0, index)).toISOString(),
  }));
  const operational = { ...base, id: 'operational-1', status: 'waiting_logist' };
  const service = new MockOrdersService({ orders: [operational, ...completed] });

  const operationalPage = await service.listOperationalOrders();
  assert.deepEqual(operationalPage.map((item) => item.id), ['operational-1']);

  const ids = [];
  let cursor = null;
  do {
    const page = await service.listTerminalOrdersPage({
      cursor,
      limit: 50,
      status: 'completed',
    });
    ids.push(...page.items.map((item) => item.id));
    assert.equal(page.totalCount, 1_000);
    if (page.hasMore) {
      assert.ok(page.nextCursor);
      assert.notEqual(page.nextCursor, String(ids.length));
    }
    cursor = page.nextCursor;
  } while (cursor);

  assert.equal(ids.length, 1_000);
  assert.equal(new Set(ids).size, 1_000);

  const searchPage = await service.listTerminalOrdersPage({
    limit: 50,
    search: 'пошуку',
    status: 'completed',
  });
  assert.equal(searchPage.items.length, 50);
  assert.equal(searchPage.totalCount, 500);
  assert.equal(searchPage.hasMore, true);
});

test('MockOrdersService creates a dispatcher order with history and list visibility', async () => {
  const service = new MockOrdersService({
    now: () => '2026-07-31T08:15:00.000Z',
    orders: mockOrderFixtures,
  });
  const created = await service.createOrder({
    clientPriceMinor: 145000,
    customerName: 'Марія Коваль',
    customerPhone: '+380501112233',
    deceasedWeightKg: 92,
    destinationAddress: 'Київський крематорій, вул. Байкова, 16',
    dispatcherComment: '',
    idempotencyKey: 'create-dispatcher-order',
    operationType: 'mortuary_pickup',
    pickupAddress: 'вул. Саксаганського, 20, Київ',
    priority: 'urgent',
    scheduledAt: '2026-07-31T08:30:00.000Z',
    serviceClass: 'standard',
  });

  assert.equal(created.orderNumber, 'PF-2026-01254');
  assert.equal(created.status, 'waiting_logist');
  assert.equal(created.clientPriceMinor, 145000);
  assert.equal(created.deceasedWeightKg, 92);
  assert.equal(created.dispatcherComment, null);
  assert.equal(created.version, 1);
  assert.equal((await service.listOrders())[0].id, created.id);
  const [history] = await service.listOrderHistory(created.id);
  assert.equal(history.type, 'created');
  assert.equal(history.summary, 'Замовлення створено');
  assert.equal(history.actor.role, 'dispatcher');
  assert.equal(history.versionBefore, null);
  assert.equal(history.versionAfter, 1);
});

test('MockOrdersService returns one order for repeated create attempts', async () => {
  const service = new MockOrdersService({
    now: () => '2026-07-31T08:15:00.000Z',
  });
  const input = {
    clientPriceMinor: 145000,
    customerName: 'Марія Коваль',
    customerPhone: '+380501112233',
    deceasedWeightKg: 92,
    destinationAddress: 'Крематорій',
    idempotencyKey: 'stable-mock-create',
    operationType: 'mortuary_pickup',
    pickupAddress: 'вул. Саксаганського, 20',
    priority: 'urgent',
    scheduledAt: '2026-07-31T08:30:00.000Z',
    serviceClass: 'standard',
  };

  const first = await service.createOrder(input);
  const retry = await service.createOrder(input);

  assert.equal(retry.id, first.id);
  assert.equal((await service.listOrders()).length, 1);
});

test('mock board assignment is idempotent and updates the shared orders store', async () => {
  const service = new MockOrdersService({
    now: () => '2026-08-03T10:00:00.000Z',
    orders: mockOrderFixtures,
  });
  const store = new OrdersStore(service);
  await store.ensureLoaded();
  const before = await store.getOrder('mock-order-1239');
  const input = {
    activeVehicleShift: null,
    assignedVehicle: {
      boardNumber: 'Борт 12',
      id: 'vehicle-12',
      model: 'Mercedes-Benz Sprinter',
      plateNumber: 'AA 1234 AB',
    },
    estimatedEndAt: '2026-08-03T13:30:00.000Z',
    expectedVersion: before.version,
    idempotencyKey: 'assign-mock-order-1239-v2-vehicle-12',
    plannedExecutorPaymentMinor: 160_000,
  };

  const assigned = await store.assignVehicle(before.id, input);
  const repeated = await store.assignVehicle(before.id, input);
  const [history] = await service.listOrderHistory(before.id);

  assert.equal(assigned.status, 'assigned');
  assert.equal(assigned.assignment.status, 'scheduled');
  assert.equal(assigned.assignment.plannedExecutorPaymentMinor, 160_000);
  assert.equal(assigned.assignedVehicle.id, 'vehicle-12');
  assert.equal(assigned.version, before.version + 1);
  assert.equal(repeated.version, assigned.version);
  assert.equal(history.summary, 'Призначено Борт 12');
  assert.equal(history.actor.role, 'logist');
  assert.equal(store.getSnapshot().ordersById[before.id].status, 'assigned');
  assert.equal(store.getSnapshot().detailsById[before.id].assignment.status, 'scheduled');
});

test('urgent mock assignment awaits confirmation from the active board driver', async () => {
  const service = new MockOrdersService({ orders: mockOrderFixtures });
  const before = await service.getOrder('mock-order-1248');
  const assigned = await service.assignVehicle(before.id, {
    activeVehicleShift: {
      driver: { id: 'driver-1', name: 'Іван Петренко' },
      id: 'shift-1',
      startedAt: '2026-08-03T07:00:00.000Z',
    },
    assignedVehicle: { boardNumber: 'Борт 12', id: 'vehicle-12', model: 'Mercedes', plateNumber: null },
    estimatedEndAt: '2026-08-03T13:30:00.000Z',
    expectedVersion: before.version,
    idempotencyKey: 'urgent-assignment',
  });

  assert.equal(assigned.status, 'assigned');
  assert.equal(assigned.assignment.status, 'pending_driver');
  assert.ok(assigned.assignment.confirmationExpiresAt);
  assert.equal(Date.parse(assigned.assignment.confirmationExpiresAt) - Date.parse(assigned.assignment.assignedAt), 10_000);
  assert.equal(assigned.activeVehicleShift.driver.name, 'Іван Петренко');
});

test('logist can return a pending urgent assignment to the queue without cancelling the order', async () => {
  const service = new MockOrdersService({ orders: mockOrderFixtures });
  const before = await service.getOrder('mock-order-1248');
  const assigned = await service.assignVehicle(before.id, { activeVehicleShift: { driver: { id: 'driver-1', name: 'Іван Петренко' }, id: 'shift-1', startedAt: '2026-08-06T10:00:00.000Z' }, assignedVehicle: { boardNumber: 'Борт 12', id: 'vehicle-12', model: 'Mercedes', plateNumber: null }, estimatedEndAt: '2026-08-06T13:30:00.000Z', expectedVersion: before.version, idempotencyKey: 'urgent-cancel-assign' });
  const returned = await service.cancelPendingUrgentAssignment(before.id, { expectedVersion: assigned.version, idempotencyKey: 'urgent-cancel' });
  const repeated = await service.cancelPendingUrgentAssignment(before.id, { expectedVersion: assigned.version, idempotencyKey: 'urgent-cancel' });
  assert.equal(returned.status, 'waiting_logist');
  assert.equal(returned.assignedVehicle, null);
  assert.equal(returned.assignment, null);
  assert.equal(returned.attentionReasons.at(-1).code, 'manual_attention');
  assert.equal(repeated.version, returned.version);
});

test('logist can cancel every non-terminal mock order and preserve its operational history', async () => {
  for (const orderId of [
    'mock-order-1248', // waiting_logist
    'mock-order-1243', // created
    'mock-order-1247', // assigned
    'mock-order-1253', // pending_driver
    'mock-order-1246', // departed_to_pickup
    'mock-order-1251', // arrived_pickup
    'mock-order-1249', // departed_to_destination
  ]) {
    const service = new MockOrdersService({
      now: () => '2026-08-06T12:00:00.000Z',
      orders: mockOrderFixtures,
    });
    const before = await service.getOrder(orderId);
    const assignedVehicleId = before.assignedVehicle?.id;
    const input = {
      expectedVersion: before.version,
      idempotencyKey: `cancel-${orderId}-${before.version}`,
    };

    const cancelled = await service.cancelOrder(orderId, input);
    const repeated = await service.cancelOrder(orderId, input);
    const [history] = await service.listOrderHistory(orderId);

    assert.equal(cancelled.status, 'cancelled');
    assert.equal(cancelled.assignment?.status, before.assignment ? 'cancelled' : undefined);
    assert.equal(cancelled.assignedVehicle?.id, assignedVehicleId);
    assert.ok(cancelled.attentionReasons?.every((reason) => reason.resolvedAt !== null) ?? true);
    assert.equal(repeated.version, cancelled.version);
    assert.equal(history.summary, 'Логіст скасував замовлення');
    assert.equal(history.actor.role, 'logist');
    assert.equal(history.changes[0].before, before.status);
    assert.equal(history.changes[0].after, 'cancelled');
  }
});

test('logist cannot cancel a completed mock order', async () => {
  const service = new MockOrdersService({ orders: mockOrderFixtures });
  const completed = await service.getOrder('mock-order-1245');

  await assert.rejects(
    () => service.cancelOrder(completed.id, {
      expectedVersion: completed.version,
      idempotencyKey: `cancel-${completed.id}-${completed.version}`,
    }),
    (error) => error.code === 'ORDER_ALREADY_COMPLETED',
  );
});

test('urgent timeout closes the assignment, returns the order to attention and is idempotent', async () => {
  const service = new MockOrdersService({ orders: mockOrderFixtures });
  const before = await service.getOrder('mock-order-1248');
  const assigned = await service.assignVehicle(before.id, {
    activeVehicleShift: { driver: { id: 'driver-1', name: 'Іван Петренко' }, id: 'shift-timeout', startedAt: '2026-08-06T10:00:00.000Z' },
    assignedVehicle: { boardNumber: 'Борт 12', id: 'vehicle-12', model: 'Mercedes', plateNumber: null },
    estimatedEndAt: '2026-08-06T13:30:00.000Z',
    expectedVersion: before.version,
    idempotencyKey: 'urgent-timeout-assign',
  });
  const timedOut = await service.timeoutPendingUrgentAssignment(before.id, {
    expectedVersion: assigned.version,
    idempotencyKey: 'urgent-timeout',
  });
  const repeated = await service.timeoutPendingUrgentAssignment(before.id, {
    expectedVersion: assigned.version,
    idempotencyKey: 'urgent-timeout',
  });
  const [history] = await service.listOrderHistory(before.id);

  assert.equal(timedOut.status, 'waiting_logist');
  assert.equal(timedOut.assignment.status, 'timed_out');
  assert.equal(timedOut.assignedVehicle, null);
  assert.equal(timedOut.attentionReasons.at(-1).code, 'driver_confirmation_timeout');
  assert.equal(history.changes.at(-1).field, 'assignmentStatus');
  assert.equal(repeated.version, timedOut.version);
});

test('a new driver confirmation failure replaces the previous failure reason', async () => {
  const service = new MockOrdersService({ orders: mockOrderFixtures });
  const before = await service.getOrder('mock-order-1248');
  const firstAssignment = await service.assignVehicle(before.id, {
    activeVehicleShift: { driver: { id: 'driver-1', name: 'Іван Петренко' }, id: 'shift-first', startedAt: '2026-08-06T10:00:00.000Z' },
    assignedVehicle: { boardNumber: 'Борт 12', id: 'vehicle-12', model: 'Mercedes', plateNumber: null },
    estimatedEndAt: '2026-08-06T13:30:00.000Z',
    expectedVersion: before.version,
    idempotencyKey: 'urgent-retry-first',
  });
  const timedOut = await service.timeoutPendingUrgentAssignment(before.id, {
    expectedVersion: firstAssignment.version,
    idempotencyKey: 'urgent-retry-timeout',
  });
  const secondAssignment = await service.assignVehicle(before.id, {
    activeVehicleShift: { driver: { id: 'driver-1', name: 'Іван Петренко' }, id: 'shift-second', startedAt: '2026-08-06T10:01:00.000Z' },
    assignedVehicle: { boardNumber: 'Борт 12', id: 'vehicle-12', model: 'Mercedes', plateNumber: null },
    estimatedEndAt: '2026-08-06T13:30:00.000Z',
    expectedVersion: timedOut.version,
    idempotencyKey: 'urgent-retry-second',
  });
  const cancelled = await service.cancelPendingUrgentAssignment(before.id, {
    expectedVersion: secondAssignment.version,
    idempotencyKey: 'urgent-retry-cancel',
  });

  assert.equal(cancelled.attentionReasons.filter((reason) => reason.resolvedAt === null).length, 1);
  assert.equal(cancelled.attentionReasons.at(-1).code, 'manual_attention');
  assert.equal(cancelled.attentionReasons.at(-1).summary, 'Водій не підтвердив готовність — потрібне нове призначення');
});

test('new mock order remains first when a seeded order has a later demo timestamp', async () => {
  const seeded = {
    ...mockOrderFixtures[0],
    createdAt: '2026-07-31T09:18:00.000Z',
  };
  const service = new MockOrdersService({
    now: () => '2026-07-31T08:18:00.000Z',
    orders: [seeded],
  });
  const created = await service.createOrder({
    clientPriceMinor: 120000,
    customerName: 'Новий клієнт',
    customerPhone: '+380501112233',
    deceasedWeightKg: 80,
    destinationAddress: 'Адреса доставки',
    idempotencyKey: 'create-newest-order',
    operationType: 'home_carry_out',
    pickupAddress: 'Адреса подачі',
    priority: 'urgent',
    scheduledAt: '2026-07-31T08:30:00.000Z',
    serviceClass: 'standard',
  });

  assert.ok(Date.parse(created.createdAt) > Date.parse(seeded.createdAt));
  assert.equal((await service.listOrders())[0].id, created.id);
});

test('dispatcher edit date and time inputs format digits progressively with strict limits', () => {
  assert.equal(formatDispatcherDateInput('3'), '3');
  assert.equal(formatDispatcherDateInput('300726'), '30.07.26');
  assert.equal(formatDispatcherDateInput('30.07.2026123'), '30.07.26');
  assert.equal(formatDispatcherTimeInput('1'), '1');
  assert.equal(formatDispatcherTimeInput('1520'), '15:20');
  assert.equal(formatDispatcherTimeInput('15:2099'), '15:20');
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

test('MockOrdersService saves dispatcher fields with optimistic versioning and preserves restricted finances', async () => {
  const service = new MockOrdersService({
    now: () => '2026-07-30T14:25:00.000Z',
    orders: mockOrderFixtures,
  });
  const before = await service.getOrder('mock-order-1248');
  const historyBefore = await service.listOrderHistory(before.id);
  const updated = await service.updateOrder(before.id, {
    clientPriceMinor: 132500,
    customerName: 'Ірина Бондаренко',
    customerPhone: '+380501234567',
    deceasedWeightKg: 90,
    destinationAddress: 'Нова адреса доставки, 4',
    dispatcherComment: 'Оновлений коментар',
    expectedVersion: before.version,
    operationType: 'mortuary_pickup',
    pickupAddress: before.pickupAddress,
    priority: before.priority,
    scheduledAt: before.scheduledAt,
    serviceClass: before.serviceClass,
  });

  assert.equal(updated.version, before.version + 1);
  assert.equal(updated.destinationAddress, 'Нова адреса доставки, 4');
  assert.equal(updated.clientPriceMinor, 132500);
  assert.equal(updated.historyCount, before.historyCount + 1);
  const historyAfter = await service.listOrderHistory(before.id);
  assert.equal(historyAfter.length, historyBefore.length + 1);
  assert.equal(historyAfter[0].actor.name, 'Іван Петренко');
  assert.equal(historyAfter[0].occurredAt, '2026-07-30T14:25:00.000Z');
  assert.equal(historyAfter[0].type, 'updated');
  assert.equal(historyAfter[0].version, updated.version);
  assert.deepEqual(
    historyAfter[0].changes.find((change) => change.field === 'destinationAddress'),
    {
      after: 'Нова адреса доставки, 4',
      before: before.destinationAddress,
      field: 'destinationAddress',
    },
  );
  await assert.rejects(
    () => service.updateOrder(before.id, { ...updated, expectedVersion: before.version }),
    (error) => error.code === 'ORDER_VERSION_CONFLICT',
  );
  assert.equal((await service.listOrderHistory(before.id)).length, historyAfter.length);
  assert.equal('executorPayments' in updated, false);
  assert.equal('companyRemainder' in updated, false);
});

test('critical dispatcher edits keep the board and create one active order review reason', async () => {
  const service = new MockOrdersService({
    now: () => '2026-08-11T10:00:00.000Z',
    orders: mockOrderFixtures,
  });
  const before = await service.getOrder('mock-order-1247');
  const updated = await service.updateOrder(before.id, {
    clientPriceMinor: before.clientPriceMinor,
    customerName: before.customerName,
    customerPhone: before.customerPhone,
    deceasedWeightKg: before.deceasedWeightKg,
    destinationAddress: 'Нова адреса призначення, 8',
    dispatcherComment: before.dispatcherComment,
    expectedVersion: before.version,
    operationType: before.operationType,
    pickupAddress: before.pickupAddress,
    priority: before.priority,
    scheduledAt: '2026-08-12T10:30:00.000Z',
    serviceClass: before.serviceClass,
  });

  assert.equal(updated.status, 'assigned');
  assert.equal(updated.assignment?.status, 'scheduled');
  assert.equal(updated.assignedVehicle?.id, before.assignedVehicle?.id);
  assert.deepEqual(
    updated.attentionReasons?.filter((reason) => reason.code === 'order_changed' && reason.resolvedAt === null)
      .map((reason) => reason.details?.changedFields),
    ['destinationAddress, scheduledAt'],
  );
  assert.deepEqual(
    updated.attentionReasons?.find((reason) => reason.code === 'order_changed')?.details?.changes,
    [
      {
        field: 'destinationAddress',
        before: before.destinationAddress,
        after: 'Нова адреса призначення, 8',
      },
      {
        field: 'scheduledAt',
        before: before.scheduledAt,
        after: '2026-08-12T10:30:00.000Z',
      },
    ],
  );

  const repeated = await service.updateOrder(updated.id, {
    clientPriceMinor: updated.clientPriceMinor,
    customerName: updated.customerName,
    customerPhone: updated.customerPhone,
    deceasedWeightKg: updated.deceasedWeightKg,
    destinationAddress: 'Ще одна адреса призначення, 9',
    dispatcherComment: updated.dispatcherComment,
    expectedVersion: updated.version,
    operationType: updated.operationType,
    pickupAddress: updated.pickupAddress,
    priority: updated.priority,
    scheduledAt: updated.scheduledAt,
    serviceClass: updated.serviceClass,
  });
  assert.equal(
    repeated.attentionReasons?.filter((reason) => reason.code === 'order_changed' && reason.resolvedAt === null).length,
    1,
  );
  assert.equal(repeated.attentionReasons?.find((reason) => reason.code === 'order_changed')?.details?.changedFields, 'destinationAddress, scheduledAt');
  assert.deepEqual(
    repeated.attentionReasons?.find((reason) => reason.code === 'order_changed')?.details?.changes,
    [
      {
        field: 'destinationAddress',
        before: before.destinationAddress,
        after: 'Ще одна адреса призначення, 9',
      },
      {
        field: 'scheduledAt',
        before: before.scheduledAt,
        after: '2026-08-12T10:30:00.000Z',
      },
    ],
  );

  const confirmed = await service.confirmAssignmentReview(repeated.id, {
    expectedVersion: repeated.version,
    idempotencyKey: 'confirm-dispatcher-change-review',
  });
  assert.equal(confirmed.status, 'assigned');
  assert.equal(confirmed.assignedVehicle?.id, before.assignedVehicle?.id);
  assert.equal(confirmed.attentionReasons?.some((reason) => reason.code === 'order_changed' && reason.resolvedAt === null), false);
});

test('reverting all unreviewed critical edits clears order review attention', async () => {
  const service = new MockOrdersService({ orders: mockOrderFixtures });
  const before = await service.getOrder('mock-order-1247');
  const changed = await service.updateOrder(before.id, {
    clientPriceMinor: before.clientPriceMinor,
    customerName: before.customerName,
    customerPhone: before.customerPhone,
    deceasedWeightKg: before.deceasedWeightKg,
    destinationAddress: 'Нова адреса призначення, 8',
    dispatcherComment: before.dispatcherComment,
    expectedVersion: before.version,
    operationType: before.operationType,
    pickupAddress: before.pickupAddress,
    priority: before.priority,
    scheduledAt: '2026-08-12T10:30:00.000Z',
    serviceClass: before.serviceClass,
  });
  const reverted = await service.updateOrder(changed.id, {
    clientPriceMinor: changed.clientPriceMinor,
    customerName: changed.customerName,
    customerPhone: changed.customerPhone,
    deceasedWeightKg: changed.deceasedWeightKg,
    destinationAddress: before.destinationAddress,
    dispatcherComment: changed.dispatcherComment,
    expectedVersion: changed.version,
    operationType: changed.operationType,
    pickupAddress: changed.pickupAddress,
    priority: changed.priority,
    scheduledAt: before.scheduledAt,
    serviceClass: changed.serviceClass,
  });

  assert.equal(
    reverted.attentionReasons?.some((reason) => reason.code === 'order_changed' && reason.resolvedAt === null),
    false,
  );
  assert.equal(
    reverted.attentionReasons?.find((reason) => reason.code === 'order_changed')?.resolvedBy?.role,
    'dispatcher',
  );
});

test('reverting one of several critical edits keeps the remaining edit visible', async () => {
  const service = new MockOrdersService({ orders: mockOrderFixtures });
  const before = await service.getOrder('mock-order-1247');
  const changed = await service.updateOrder(before.id, {
    clientPriceMinor: before.clientPriceMinor,
    customerName: before.customerName,
    customerPhone: before.customerPhone,
    deceasedWeightKg: before.deceasedWeightKg,
    destinationAddress: 'Нова адреса призначення, 8',
    dispatcherComment: before.dispatcherComment,
    expectedVersion: before.version,
    operationType: before.operationType,
    pickupAddress: before.pickupAddress,
    priority: before.priority,
    scheduledAt: '2026-08-12T10:30:00.000Z',
    serviceClass: before.serviceClass,
  });
  const partiallyReverted = await service.updateOrder(changed.id, {
    clientPriceMinor: changed.clientPriceMinor,
    customerName: changed.customerName,
    customerPhone: changed.customerPhone,
    deceasedWeightKg: changed.deceasedWeightKg,
    destinationAddress: before.destinationAddress,
    dispatcherComment: changed.dispatcherComment,
    expectedVersion: changed.version,
    operationType: changed.operationType,
    pickupAddress: changed.pickupAddress,
    priority: changed.priority,
    scheduledAt: changed.scheduledAt,
    serviceClass: changed.serviceClass,
  });
  const reason = partiallyReverted.attentionReasons?.find((item) => item.code === 'order_changed');

  assert.equal(reason?.resolvedAt, null);
  assert.equal(reason?.details?.changedFields, 'scheduledAt');
  assert.deepEqual(reason?.details?.changes, [{
    field: 'scheduledAt',
    before: before.scheduledAt,
    after: '2026-08-12T10:30:00.000Z',
  }]);
});

test('a later critical edit after board reassignment creates a fresh attention reason', async () => {
  const service = new MockOrdersService({ orders: mockOrderFixtures });
  const before = await service.getOrder('mock-order-1247');
  const changed = await service.updateOrder(before.id, {
    clientPriceMinor: before.clientPriceMinor,
    customerName: before.customerName,
    customerPhone: before.customerPhone,
    deceasedWeightKg: before.deceasedWeightKg,
    destinationAddress: 'Нова адреса призначення, 8',
    dispatcherComment: before.dispatcherComment,
    expectedVersion: before.version,
    operationType: before.operationType,
    pickupAddress: before.pickupAddress,
    priority: before.priority,
    scheduledAt: before.scheduledAt,
    serviceClass: before.serviceClass,
  });
  const reassigned = await service.assignVehicle(changed.id, {
    activeVehicleShift: null,
    assignedVehicle: {
      boardNumber: 'Борт 04',
      id: 'vehicle-04',
      model: 'Mercedes-Benz Sprinter',
      plateNumber: 'AA 0404 AA',
    },
    estimatedEndAt: changed.scheduledEndAt ?? '2026-08-12T12:00:00.000Z',
    expectedVersion: changed.version,
    idempotencyKey: 'reassign-after-order-change',
    plannedExecutorPaymentMinor: changed.financialPlan?.plannedExecutorPaymentMinor ?? null,
  });
  assert.equal(reassigned.attentionReasons?.some((reason) => reason.code === 'order_changed' && reason.resolvedAt === null), false);

  const editedAgain = await service.updateOrder(reassigned.id, {
    clientPriceMinor: reassigned.clientPriceMinor,
    customerName: reassigned.customerName,
    customerPhone: reassigned.customerPhone,
    deceasedWeightKg: reassigned.deceasedWeightKg,
    destinationAddress: before.destinationAddress,
    dispatcherComment: reassigned.dispatcherComment,
    expectedVersion: reassigned.version,
    operationType: reassigned.operationType,
    pickupAddress: reassigned.pickupAddress,
    priority: reassigned.priority,
    scheduledAt: reassigned.scheduledAt,
    serviceClass: reassigned.serviceClass,
  });
  assert.equal(editedAgain.attentionReasons?.some((reason) => reason.code === 'order_changed' && reason.resolvedAt === null), true);
});

test('dispatcher edits that do not affect assignment do not create order review attention', async () => {
  const service = new MockOrdersService({ orders: mockOrderFixtures });
  const before = await service.getOrder('mock-order-1247');
  const updated = await service.updateOrder(before.id, {
    clientPriceMinor: before.clientPriceMinor + 100,
    customerName: 'Оновлене ім’я',
    customerPhone: '+380501112233',
    deceasedWeightKg: before.deceasedWeightKg,
    destinationAddress: before.destinationAddress,
    dispatcherComment: before.dispatcherComment,
    expectedVersion: before.version,
    operationType: before.operationType,
    pickupAddress: before.pickupAddress,
    priority: before.priority,
    scheduledAt: before.scheduledAt,
    serviceClass: before.serviceClass,
  });

  assert.equal(updated.assignedVehicle?.id, before.assignedVehicle?.id);
  assert.equal(updated.attentionReasons?.some((reason) => reason.code === 'order_changed' && reason.resolvedAt === null), false);
});

test('MockOrdersService exposes realistic isolated history newest first', async () => {
  const service = new MockOrdersService({ orders: mockOrderFixtures });
  const detail = await service.getOrder('mock-order-1248');
  const history = await service.listOrderHistory(detail.id);

  assert.equal(history.length, 5);
  assert.equal(detail.historyCount, 4);
  assert.equal(detail.version, 5);
  assert.equal(history[0].type, 'updated');
  assert.equal(history[0].actor.role, 'dispatcher');
  assert.equal(history.at(-1).type, 'created');
  assert.ok(
    history.every((entry, index) =>
      index === history.length - 1 ||
      Date.parse(entry.occurredAt) >= Date.parse(history[index + 1].occurredAt),
    ),
  );
  assert.deepEqual(
    history.map((entry) => entry.versionAfter),
    [5, 4, 3, 2, 1],
  );
  const firstPage = await service.listOrderHistoryPage(detail.id, { limit: 2 });
  const secondPage = await service.listOrderHistoryPage(detail.id, {
    cursor: firstPage.nextCursor,
    limit: 2,
  });
  const finalPage = await service.listOrderHistoryPage(detail.id, {
    cursor: secondPage.nextCursor,
    limit: 2,
  });
  assert.deepEqual(firstPage.items.map((entry) => entry.versionAfter), [5, 4]);
  assert.equal(firstPage.hasMore, true);
  assert.deepEqual(secondPage.items.map((entry) => entry.versionAfter), [3, 2]);
  assert.equal(secondPage.hasMore, true);
  assert.deepEqual(finalPage.items.map((entry) => entry.versionAfter), [1]);
  assert.equal(finalPage.hasMore, false);
  assert.equal(finalPage.nextCursor, null);
  assert.equal(history.at(-1).versionBefore, null);
  assert.ok(history.every((entry) => entry.orderId === detail.id));
  assert.ok(history.every((entry) => entry.statusAtChange));
  assert.ok(history.every((entry) => Date.parse(entry.occurredAt) <= Date.now()));

  history[0].summary = 'mutated outside service';
  history[0].changes[0].after = 'mutated';
  const freshHistory = await service.listOrderHistory(detail.id);
  assert.notEqual(freshHistory[0].summary, 'mutated outside service');
  assert.notEqual(freshHistory[0].changes[0].after, 'mutated');
  await assert.rejects(
    () => service.listOrderHistory('missing-order'),
    (error) => error.code === 'ORDER_NOT_FOUND',
  );
});

test('dispatcher history keeps one immutable event for a save with multiple safe field changes', async () => {
  const service = new MockOrdersService({ orders: mockOrderFixtures });
  const detail = await service.getOrder('mock-order-1248');
  const history = await service.listOrderHistory(detail.id);
  const updated = await service.updateOrder(detail.id, {
    clientPriceMinor: 150000,
    customerName: detail.customerName,
    customerPhone: detail.customerPhone,
    deceasedWeightKg: 95,
    destinationAddress: 'Нова адреса доставки, 4',
    dispatcherComment: detail.dispatcherComment,
    expectedVersion: detail.version,
    operationType: detail.operationType,
    pickupAddress: detail.pickupAddress,
    priority: detail.priority,
    scheduledAt: detail.scheduledAt,
    serviceClass: detail.serviceClass,
  });
  const [latest] = await service.listOrderHistory(detail.id);
  assert.equal(latest.versionAfter, updated.version);
  assert.equal(latest.changes.length, 3);
  assert.equal(latest.versionBefore, detail.version);
  assert.equal(latest.changes.some((change) => change.field === 'clientPriceMinor'), true);
  assert.equal('executorPayments' in latest, false);
  assert.equal('companyRemainder' in latest, false);
});

test('MockOrdersService saves terminal order changes as ordinary history events', async () => {
  const service = new MockOrdersService({
    now: () => '2026-07-30T16:10:00.000Z',
    orders: mockOrderFixtures,
  });
  const before = await service.getOrder('mock-order-1245');
  const updated = await service.updateOrder(before.id, {
    clientPriceMinor: before.clientPriceMinor,
    customerName: before.customerName,
    customerPhone: before.customerPhone,
    deceasedWeightKg: before.deceasedWeightKg,
    destinationAddress: `${before.destinationAddress}, службовий вхід`,
    dispatcherComment: before.dispatcherComment,
    expectedVersion: before.version,
    operationType: before.operationType,
    pickupAddress: before.pickupAddress,
    priority: before.priority,
    scheduledAt: before.scheduledAt,
    serviceClass: before.serviceClass,
  });
  const [change] = await service.listOrderHistory(before.id);

  assert.equal(change.type, 'updated');
  assert.equal(change.version, updated.version);
  assert.equal(change.actor.role, 'dispatcher');
});

test('dispatcher order selectors filter and sort without mutating source data', () => {
  const source = [...mockOrderFixtures].reverse();
  const result = filterAndSortOrders(source, 'waiting', 'PF-2026');

  assert.ok(result.length > 0);
  assert.ok(result.every((order) => ['created', 'waiting_logist'].includes(order.status)));
  assert.deepEqual(source.map((order) => order.id), [...mockOrderFixtures].reverse().map((order) => order.id));
  assert.equal(result[0].orderNumber, 'PF-2026-01250');
});

test('dispatcher orders are newest by creation time even when their execution date is later', () => {
  const [olderCreatedLaterExecution, newerCreatedEarlierExecution] = mockOrderFixtures.slice(0, 2).map(
    (order, index) => ({
      ...order,
      createdAt: index === 0 ? '2026-07-30T08:00:00.000Z' : '2026-07-31T08:00:00.000Z',
      id: `creation-sort-${index}`,
      scheduledAt: index === 0 ? '2026-08-05T12:00:00.000Z' : '2026-07-31T09:00:00.000Z',
    }),
  );

  const result = filterAndSortOrders(
    [olderCreatedLaterExecution, newerCreatedEarlierExecution],
    'all',
    '',
  );

  assert.equal(result[0].id, newerCreatedEarlierExecution.id);
  assert.equal(result[1].id, olderCreatedLaterExecution.id);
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
