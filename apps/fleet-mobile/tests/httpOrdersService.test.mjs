import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError } from '@project-fleet/api-client';
import { orderOperationOptions } from '@project-fleet/shared';

import { HttpOrdersService } from '../src/services/orders/httpOrdersService.ts';
import { OrdersStore } from '../src/state/OrdersStore.ts';
import {
  getLogistWorkStage,
  getLogistWorkTerminalOrders,
  isAssignedWorkOrder,
} from '../src/features/logist/logistWorkModel.ts';

const operationTypes = [
  { code: 'mortuary_pickup', id: 'operation-morgue', isActive: true, name: 'Забір у морг' },
  { code: 'home_carry_out', id: 'operation-home', isActive: true, name: 'Винос з дому' },
  { code: 'cemetery_procession', id: 'operation-cemetery', isActive: true, name: 'Процесія на кладовище' },
  { code: 'cremation_transit', id: 'operation-cremation', isActive: false, name: 'Транзит на кремацію' },
];

const order = {
  clientPriceMinor: 1250000,
  createdAt: '2026-08-03T08:00:00.000Z',
  createdBy: { id: 'dispatcher-1', name: 'Іван Петренко', role: 'dispatcher' },
  customerName: 'Марія Коваль',
  customerPhone: '+380671234567',
  deceasedWeightKg: 85,
  destinationAddress: 'Київський крематорій, вул. Байкова, 16',
  dispatcherComment: 'Підʼїзд з двору.',
  historyCount: 2,
  id: 'order-1',
  operationType: { code: 'mortuary_pickup', id: 'operation-morgue', name: 'Забір у морг' },
  pickupAddress: 'вул. Велика Васильківська, 102',
  priority: 'urgent',
  publicNumber: 'PF-2026-01250',
  scheduledAt: '2026-08-03T15:20:00.000Z',
  serviceClass: 'vip',
  status: 'waiting_logist',
  version: 2,
};

class FakeTransport {
  constructor(responses) {
    this.responses = [...responses];
    this.requests = [];
  }

  async request(input) {
    this.requests.push(input);
    const response = this.responses.shift();
    if (response instanceof Error) throw response;
    return response;
  }
}

test('HTTP orders adapter maps and sorts the server list newest first', async () => {
  const transport = new FakeTransport([
    [
      { ...order, createdAt: '2026-08-01T08:00:00.000Z', id: 'order-old' },
      order,
    ],
  ]);

  const result = await new HttpOrdersService(transport).listOrders();

  assert.deepEqual(result.map((item) => item.id), ['order-1', 'order-old']);
  assert.deepEqual(result[0], {
    createdAt: '2026-08-03T08:00:00.000Z',
    customerName: 'Марія Коваль',
    destinationAddress: 'Київський крематорій, вул. Байкова, 16',
    id: 'order-1',
    operationType: 'mortuary_pickup',
    orderNumber: 'PF-2026-01250',
    pickupAddress: 'вул. Велика Васильківська, 102',
    priority: 'urgent',
    scheduledAt: '2026-08-03T15:20:00.000Z',
    serviceClass: 'vip',
    status: 'waiting_logist',
    version: 2,
  });
  assert.deepEqual(transport.requests, [
    { authenticated: true, method: 'GET', path: '/api/v1/orders' },
  ]);
});

test('HTTP operational orders request the server projection and exclude ignored terminal rows', async () => {
  const transport = new FakeTransport([[
    { ...order, id: 'completed-order', status: 'completed' },
    order,
  ]]);

  const result = await new HttpOrdersService(transport).listOperationalOrders();

  assert.deepEqual(result.map((item) => item.id), ['order-1']);
  assert.equal(transport.requests[0].path, '/api/v1/orders');
  assert.deepEqual(transport.requests[0].query, { lifecycle: 'operational' });
});

test('HTTP terminal archive preserves exact cursor metadata and query parameters', async () => {
  const completed = {
    ...order,
    id: 'completed-order',
    status: 'completed',
    updatedAt: '2026-08-03T16:00:00.000Z',
  };
  const transport = new FakeTransport([{
    data: [completed],
    meta: {
      hasMore: true,
      nextCursor: 'opaque-next',
      requestId: 'request-archive-1',
      totalCount: 101,
    },
  }]);

  const page = await new HttpOrdersService(transport).listTerminalOrdersPage({
    cursor: 'opaque-current',
    limit: 50,
    search: ' PF-2026 ',
    status: 'completed',
  });

  assert.equal(page.items[0].id, 'completed-order');
  assert.equal(page.nextCursor, 'opaque-next');
  assert.equal(page.hasMore, true);
  assert.equal(page.totalCount, 101);
  assert.deepEqual(transport.requests[0].query, {
    cursor: 'opaque-current',
    limit: 50,
    search: 'PF-2026',
    status: 'completed',
  });
  assert.equal(transport.requests[0].responseMode, 'envelope');
});

test('HTTP terminal archive uses one legacy full-list fallback when pagination metadata is absent', async () => {
  const cancelled = {
    ...order,
    customerName: 'Потрібний клієнт',
    id: 'cancelled-order',
    status: 'cancelled',
    updatedAt: '2026-08-03T17:00:00.000Z',
  };
  const transport = new FakeTransport([
    [cancelled],
    [cancelled, { ...cancelled, customerName: 'Інший', id: 'other-order' }],
  ]);

  const page = await new HttpOrdersService(transport).listTerminalOrdersPage({
    limit: 10,
    search: 'потрібний',
    status: 'cancelled',
  });

  assert.deepEqual(page.items.map((item) => item.id), ['cancelled-order']);
  assert.equal(page.hasMore, false);
  assert.equal(page.totalCount, 1);
  assert.equal(transport.requests.length, 2);
  assert.equal(transport.requests[1].responseMode, undefined);
});

test('HTTP terminal archive rejects partial pagination metadata without hiding it behind fallback', async () => {
  const transport = new FakeTransport([{
    data: [{ ...order, status: 'completed' }],
    meta: { hasMore: false, nextCursor: null, totalCount: 1 },
  }]);

  await assert.rejects(
    () => new HttpOrdersService(transport).listTerminalOrdersPage({ status: 'completed' }),
    (error) => error instanceof ApiError && error.code === 'ORDERS_RESPONSE_INVALID',
  );
  assert.equal(transport.requests.length, 1);
});

test('HTTP orders adapter keeps the queue available when a list item has incomplete optional assignment context', async () => {
  const result = await new HttpOrdersService(new FakeTransport([[
    {
      ...order,
      assignedVehicle: { id: 'vehicle-12' },
      status: 'assigned',
      version: 3,
    },
  ]])).listOrders();

  assert.equal(result.length, 1);
  assert.equal(result[0].status, 'assigned');
  assert.equal(result[0].assignedVehicle, undefined);
  assert.equal(result[0].orderNumber, 'PF-2026-01250');
});

test('HTTP orders adapter moves a completed driver workflow into the completed order status', async () => {
  const result = await new HttpOrdersService(new FakeTransport([[
    {
      ...order,
      status: 'in_progress',
      tripStage: 'departed_to_pickup',
      workflowStatus: 'completed',
    },
  ]])).listOrders();

  assert.equal(result[0].status, 'completed');
  assert.equal(result[0].tripStage, 'completed');
});

test('HTTP orders adapter moves a broken in-progress board order back into the logist queue', async () => {
  const result = await new HttpOrdersService(new FakeTransport([[
    {
      ...order,
      activeAssignment: null,
      activeShift: null,
      activeVehicleShift: null,
      assignedVehicle: null,
      assignment: null,
      attentionReasons: [
        {
          code: 'resource_unavailable',
          detectedAt: '2026-08-03T10:10:00.000Z',
          details: {
            breakdownReason: 'engine',
            driverId: 'driver-1',
            driverName: 'Олег Петренко',
            vehicleBoardNumber: 'Борт 12',
            vehicleId: 'vehicle-12',
          },
          resolvedAt: null,
          resolvedBy: null,
          source: 'system',
          summary: 'Борт став недоступним',
        },
      ],
      currentDriver: null,
      status: 'waiting_logist',
      tripStage: null,
      version: 9,
      workflowStatus: 'queue',
    },
  ]])).listOrders();

  assert.equal(result[0].status, 'waiting_logist');
  assert.equal(result[0].tripStage, null);
  assert.equal(result[0].assignment, null);
  assert.equal(result[0].assignedVehicle, null);
  assert.equal(result[0].activeVehicleShift, null);
  assert.deepEqual(result[0].attentionReasons, [
    {
      code: 'resource_unavailable',
      detectedAt: '2026-08-03T10:10:00.000Z',
      details: {
        breakdownReason: 'engine',
        driverId: 'driver-1',
        driverName: 'Олег Петренко',
        vehicleBoardNumber: 'Борт 12',
        vehicleId: 'vehicle-12',
      },
      resolvedAt: null,
      resolvedBy: null,
      source: 'system',
      summary: 'Борт став недоступним',
    },
  ]);
});

test('HTTP orders adapter prefers the current driver workflow over a stale trip stage', async () => {
  const result = await new HttpOrdersService(new FakeTransport([[
    {
      ...order,
      status: 'in_progress',
      tripStage: 'departed_to_pickup',
      workflowStatus: 'arrived_pickup',
    },
  ]])).listOrders();

  assert.equal(result[0].status, 'in_progress');
  assert.equal(result[0].tripStage, 'arrived_pickup');
});

test('HTTP operational polling updates active stages and a bounded detail resync resolves completion', async () => {
  const initial = {
    ...order,
    status: 'in_progress',
    tripStage: 'departed_to_pickup',
    workflowStatus: 'departed_to_pickup',
    version: 3,
  };
  const stages = [
    ['arrived_pickup', 'in_progress', 'Водій на місці подачі'],
    ['departed_to_destination', 'in_progress', 'В дорозі до призначення'],
  ];
  const completed = {
    ...initial,
    status: 'completed',
    tripStage: 'completed',
    workflowStatus: 'completed',
    version: 6,
  };
  const transport = new FakeTransport([
    initial,
    ...stages.map(([stage, status], index) => [{
      ...initial,
      status,
      tripStage: stage,
      workflowStatus: stage,
      version: 4 + index,
    }]),
    [], // The terminal order leaves the operational projection.
    completed, // OrdersProvider schedules one bounded detail resync for its id.
    [initial], // A late old list response must not restore the active card.
  ]);
  const store = new OrdersStore(new HttpOrdersService(transport));
  await store.getOrder(order.id);

  for (const [index, [stage, status, label]] of stages.entries()) {
    await store.refresh('silent');
    const snapshot = store.getSnapshot();
    const current = snapshot.ordersById[order.id];
    assert.equal(current.tripStage, stage);
    assert.equal(current.status, status);
    assert.equal(current.version, 4 + index);
    assert.equal(getLogistWorkStage(current), label);
    assert.equal(snapshot.detailsById[order.id].tripStage, stage);
    assert.equal(isAssignedWorkOrder(current), true);
    assert.equal(getLogistWorkTerminalOrders([current], 'completed').length, 0);
  }

  await store.refresh('silent');
  assert.deepEqual(store.getSnapshot().orderIds, []);
  await store.getOrder(order.id);
  assert.equal(getLogistWorkStage(store.getSnapshot().ordersById[order.id]), 'Завершено');
  assert.equal(getLogistWorkTerminalOrders(
    [store.getSnapshot().ordersById[order.id]],
    'completed',
  ).length, 1);
  await store.refresh('silent');
  assert.equal(store.getSnapshot().ordersById[order.id].status, 'completed');
  assert.deepEqual(store.getSnapshot().orderIds, []);
  assert.equal(transport.requests.filter((request) => request.path.endsWith('/order-1')).length, 2);
});

test('HTTP orders adapter keeps a valid assignment when another management block is incomplete', async () => {
  const result = await new HttpOrdersService(new FakeTransport([[
    {
      ...order,
      activeAssignment: {
        assignedAt: '2026-08-03T08:05:00.000Z',
        assignedBy: { fullName: 'Олена Кравченко', id: 'logist-1', role: 'logist' },
        confirmationExpiresAt: null,
        id: 'assignment-1',
        orderId: 'order-1',
        status: 'scheduled',
        vehicleId: 'vehicle-12',
      },
      assignedVehicle: 'invalid optional projection',
      status: 'assigned',
      version: 3,
    },
  ]])).listOrders();

  assert.equal(result[0].assignment?.vehicleId, 'vehicle-12');
  assert.equal(result[0].assignment?.status, 'scheduled');
  assert.equal(result[0].assignedVehicle, undefined);
});

test('HTTP orders adapter maps detail and complete order audit history', async () => {
  const transport = new FakeTransport([
    order,
    [
      {
        actor: { id: 'driver-1', name: 'Олег Бондаренко', role: 'driver' },
        changes: [{ after: 'departed_to_pickup', before: 'assigned', field: 'tripStage' }],
        id: 'history-new',
        occurredAt: '2026-08-03T11:00:00.000Z',
        orderId: 'order-1',
        statusAtChange: 'in_progress',
        type: 'trip_stage_changed',
        versionAfter: 4,
        versionBefore: 3,
      },
      {
        actor: { id: 'driver-1', name: 'Олег Бондаренко', role: 'driver' },
        changes: [{ after: { code: 'home_carry_out' }, before: { code: 'mortuary_pickup' }, field: 'operationType' }],
        id: 'history-old',
        occurredAt: '2026-08-03T10:00:00.000Z',
        orderId: 'order-1',
        statusAtChange: 'assigned',
        summary: 'Тип операції змінено',
        type: 'updated',
        versionAfter: null,
        versionBefore: 2,
      },
    ],
  ]);
  const service = new HttpOrdersService(transport);

  const [detail, history] = await Promise.all([
    service.getOrder('order / 1'),
    service.listOrderHistory('order / 1'),
  ]);

  assert.equal(detail.clientPriceMinor, 1250000);
  assert.equal(detail.dispatcherName, 'Іван Петренко');
  assert.equal(detail.version, 2);
  assert.equal(history[0].actor.id, 'driver-1');
  assert.equal(history[0].type, 'trip_stage_changed');
  assert.deepEqual(history[0].changes, [
    { after: 'departed_to_pickup', before: 'assigned', field: 'tripStage' },
  ]);
  assert.equal(history[1].actor.role, 'driver');
  assert.equal(history[1].versionAfter, null);
  assert.deepEqual(history[1].changes[0], {
    after: 'home_carry_out', before: 'mortuary_pickup', field: 'operationType',
  });
  assert.equal(history[0].summary, '');
  assert.deepEqual(transport.requests.map((request) => request.path).sort(), [
    '/api/v1/orders/order%20%2F%201',
    '/api/v1/orders/order%20%2F%201/history',
  ]);
  assert.ok(transport.requests.every((request) => request.authenticated));
});

test('HTTP orders adapter reads the documented history data envelope', async () => {
  const transport = new FakeTransport([{
    data: [{
      actor: { id: 'dispatcher-1', name: 'Іван Петренко', role: 'dispatcher' },
      changes: [{ after: '08:30', before: '08:00', field: 'scheduledAt' }],
      id: 'history-envelope',
      occurredAt: '2026-08-03T11:00:00.000Z',
      orderId: 'order-1',
      statusAtChange: 'waiting_logist',
      summary: 'Час виконання змінено',
      type: 'updated',
      versionAfter: 3,
      versionBefore: 2,
    }],
    meta: { requestId: 'request-1' },
  }]);

  const history = await new HttpOrdersService(transport).listOrderHistory('order-1');

  assert.equal(history.length, 1);
  assert.equal(history[0].id, 'history-envelope');
  assert.equal(history[0].changes[0].field, 'scheduledAt');
  assert.deepEqual(transport.requests, [{
    authenticated: true,
    maxResponseBytes: 2_000_000,
    method: 'GET',
    path: '/api/v1/orders/order-1/history',
  }]);
});

test('HTTP orders adapter forwards cancellation to the history request', async () => {
  const transport = new FakeTransport([{ data: [], meta: { requestId: 'request-1' } }]);
  const controller = new AbortController();

  await new HttpOrdersService(transport).listOrderHistory('order-1', {
    signal: controller.signal,
  });

  assert.equal(transport.requests[0].signal, controller.signal);
  assert.equal(transport.requests[0].maxResponseBytes, 2_000_000);
});

test('HTTP orders adapter reads cursor metadata and requests the next history page', async () => {
  const transport = new FakeTransport([{
    data: [{
      actor: { id: 'dispatcher-1', name: 'Іван Петренко', role: 'dispatcher' },
      changes: [],
      id: 'history-page-2',
      occurredAt: '2026-08-03T11:00:00.000Z',
      orderId: 'order-1',
      statusAtChange: 'waiting_logist',
      summary: 'Змінено',
      type: 'updated',
      versionAfter: 3,
      versionBefore: 2,
    }],
    meta: { hasMore: true, nextCursor: 'cursor-page-3', requestId: 'request-2' },
  }]);

  const page = await new HttpOrdersService(transport).listOrderHistoryPage('order-1', {
    cursor: 'cursor-page-2',
    limit: 50,
  });

  assert.equal(page.items[0].id, 'history-page-2');
  assert.equal(page.hasMore, true);
  assert.equal(page.nextCursor, 'cursor-page-3');
  assert.deepEqual(transport.requests[0].query, {
    cursor: 'cursor-page-2',
    limit: 50,
  });
});

test('HTTP orders adapter keeps legacy audit rows from breaking the whole history', async () => {
  const transport = new FakeTransport([{
    data: [{
      actor: { fullName: 'Test Logist', id: 'logist-1', role: 'logist' },
      changes: [
        { after: 'vehicle-new', before: 'vehicle-old', field: 'assignedVehicleId' },
        { after: 'internal-value', before: null, field: 'internalAuditField' },
      ],
      id: 'history-legacy-audit',
      occurredAt: '2026-08-16T10:00:00.000Z',
      orderId: 'order-1',
      statusAtChange: 'pending_driver',
      summary: 'Борт перепризначено',
      type: 'order.updated',
      versionAfter: 4,
      versionBefore: 3,
    }],
    meta: { requestId: 'request-legacy' },
  }]);

  const [entry] = await new HttpOrdersService(transport).listOrderHistory('order-1');

  assert.equal(entry.actor.name, 'Test Logist');
  assert.equal(entry.statusAtChange, 'assigned');
  assert.equal(entry.type, 'updated');
  assert.deepEqual(entry.changes, [{
    after: 'vehicle-new',
    before: 'vehicle-old',
    field: 'vehicleId',
  }]);
});

test('HTTP orders adapter keeps the shared management projection for every role', async () => {
  const managementOrder = {
    ...order,
    activeVehicleShift: {
      driver: { id: 'driver-1', name: 'Олег Петренко' },
      id: 'shift-1',
      startedAt: '2026-08-03T08:00:00.000Z',
    },
    assignedVehicle: {
      boardNumber: 'Борт 12',
      id: 'vehicle-12',
      model: 'Mercedes-Benz Sprinter',
      plateNumber: 'AA 1020 BK',
    },
    assignment: {
      assignedAt: '2026-08-03T08:05:00.000Z',
      assignedBy: { id: 'logist-1', name: 'Логіст', role: 'logist' },
      confirmationExpiresAt: null,
      id: 'assignment-1',
      orderId: 'order-1',
      plannedExecutorPaymentMinor: 160000,
      status: 'confirmed',
      vehicleId: 'vehicle-12',
    },
    attentionReasons: [{
      code: 'order_changed',
      detectedAt: '2026-08-03T08:10:00.000Z',
      details: {
        changedFields: ['scheduledAt', 'destinationAddress'],
        changes: [
          { field: 'scheduledAt', before: '2026-08-03T15:20:00.000Z', after: '2026-08-03T16:00:00.000Z' },
          { field: 'destinationAddress', before: 'Стара адреса', after: 'Нова адреса' },
        ],
      },
      resolvedAt: null,
      resolvedBy: null,
      source: 'dispatcher',
      summary: 'Критичні дані замовлення змінилися після призначення',
    }],
    financialPlan: {
      companyRemainderMinor: 1090000,
      plannedExecutorPaymentMinor: 160000,
      recordedAt: '2026-08-03T08:05:00.000Z',
      recordedBy: { id: 'logist-1', name: 'Логіст', role: 'logist' },
    },
    scheduledEndAt: '2026-08-03T17:20:00.000Z',
    tripStage: 'not_started',
    updatedAt: '2026-08-03T08:10:00.000Z',
  };
  const service = new HttpOrdersService(new FakeTransport([managementOrder]));

  const detail = await service.getOrder('order-1');

  assert.equal(detail.scheduledEndAt, '2026-08-03T17:20:00.000Z');
  assert.equal(detail.assignedVehicle?.boardNumber, 'Борт 12');
  assert.equal(detail.activeVehicleShift?.driver.name, 'Олег Петренко');
  assert.equal(detail.assignment?.status, 'confirmed');
  assert.equal(detail.financialPlan?.plannedExecutorPaymentMinor, 160000);
  assert.equal(detail.attentionReasons?.[0]?.code, 'order_changed');
  assert.deepEqual(detail.attentionReasons?.[0]?.details?.changedFields, ['scheduledAt', 'destinationAddress']);
  assert.deepEqual(detail.attentionReasons?.[0]?.details?.changes, [
    { field: 'scheduledAt', before: '2026-08-03T15:20:00.000Z', after: '2026-08-03T16:00:00.000Z' },
    { field: 'destinationAddress', before: 'Стара адреса', after: 'Нова адреса' },
  ]);
});

test('HTTP orders adapter accepts a negative company remainder', async () => {
  const detail = await new HttpOrdersService(new FakeTransport([{
    ...order,
    financialPlan: {
      companyRemainderMinor: -40000,
      plannedExecutorPaymentMinor: 160000,
      recordedAt: '2026-08-03T08:05:00.000Z',
      recordedBy: { id: 'logist-1', name: 'Логіст', role: 'logist' },
    },
  }])).getOrder('order-1');

  assert.equal(detail.financialPlan?.companyRemainderMinor, -40000);
});

test('HTTP orders adapter preserves driver refusal identity in attention details', async () => {
  const detail = await new HttpOrdersService(new FakeTransport([{
    ...order,
    attentionReasons: [{
      code: 'driver_rejected',
      detectedAt: '2026-08-03T08:10:00.000Z',
      details: {
        driverComment: 'Потрібне інше оснащення',
        driverId: 'driver-1',
        driverName: 'Олег Петренко',
        driverRejectionReason: 'order_conditions_mismatch',
        vehicleBoardNumber: 'Борт 04',
        vehicleModel: 'Mercedes-Benz Sprinter',
        vehiclePlateNumber: 'AA 4404 КХ',
      },
      resolvedAt: null,
      resolvedBy: null,
      source: 'driver',
      summary: 'Водій відмовився',
    }],
  }])).getOrder('order-1');

  assert.equal(detail.attentionReasons?.[0]?.details?.driverId, 'driver-1');
  assert.equal(detail.attentionReasons?.[0]?.details?.driverName, 'Олег Петренко');
  assert.equal(detail.attentionReasons?.[0]?.details?.driverRejectionReason, 'order_conditions_mismatch');
  assert.equal(detail.attentionReasons?.[0]?.details?.vehicleBoardNumber, 'Борт 04');
  assert.equal(detail.attentionReasons?.[0]?.details?.vehicleModel, 'Mercedes-Benz Sprinter');
});

test('HTTP orders adapter reads logist vehicle candidates and sends draft duration', async () => {
  const transport = new FakeTransport([[
    {
      activeShift: {
        driver: { fullName: 'Олег Петренко', id: 'driver-1' },
        id: 'shift-1',
        startedAt: '2026-08-03T08:00:00.000Z',
      },
      availability: 'warning',
      blockedReason: null,
      boardNumber: 'Борт 12',
      freeInterval: {
        endAt: '2026-08-03T17:20:00.000Z',
        startAt: '2026-08-03T15:20:00.000Z',
      },
      model: 'Mercedes-Benz Sprinter',
      nextOrder: {
        id: 'order-next',
        publicNumber: 'PF-2026-01251',
        scheduledAt: '2026-08-03T18:00:00.000Z',
        scheduledEndAt: '2026-08-03T19:00:00.000Z',
      },
      plateNumber: 'AA 1020 BK',
      previousOrder: null,
      serviceClass: 'vip',
      technicalStatus: 'ready',
      vehicleId: 'vehicle-12',
      warningReasons: ['short_turnaround_after'],
      warningSources: ['next_order'],
    },
  ]]);

  const candidates = await new HttpOrdersService(transport)
    .listVehicleCandidates('order / 1', 120);

  assert.equal(candidates[0].vehicleId, 'vehicle-12');
  assert.equal(candidates[0].activeShift?.driverName, 'Олег Петренко');
  assert.equal(candidates[0].nextOrder?.orderNumber, 'PF-2026-01251');
  assert.deepEqual(transport.requests, [{
    authenticated: true,
    method: 'GET',
    path: '/api/v1/logist/orders/order%20%2F%201/vehicle-candidates',
    query: { durationMinutes: 120 },
  }]);
});

test('HTTP orders adapter accepts the documented candidate interval shape without optional warning reasons', async () => {
  const candidates = await new HttpOrdersService(new FakeTransport([[
    {
      activeShift: {
        driver: { id: 'driver-1', name: 'Олег Петренко' },
        id: 'shift-1',
        startedAt: '2026-08-03T08:00:00.000Z',
      },
      availability: 'available',
      blockedReason: null,
      boardNumber: 'Борт 12',
      freeInterval: {
        end: '2026-08-03T17:20:00.000Z',
        start: '2026-08-03T15:20:00.000Z',
      },
      model: 'Mercedes-Benz Sprinter',
      nextOrder: null,
      plateNumber: 'AA 1020 BK',
      previousOrder: null,
      serviceClass: 'standard',
      technicalStatus: 'ready',
      vehicleId: 'vehicle-12',
      warningSources: [],
    },
  ]])).listVehicleCandidates('order-1');

  assert.equal(candidates[0].freeInterval?.startAt, '2026-08-03T15:20:00.000Z');
  assert.equal(candidates[0].freeInterval?.endAt, '2026-08-03T17:20:00.000Z');
  assert.deepEqual(candidates[0].warningReasons, []);
});

test('HTTP orders adapter rejects a turnaround warning without its documented neighbour', async () => {
  await assert.rejects(
    new HttpOrdersService(new FakeTransport([[
      {
        availability: 'warning',
        blockedReason: null,
        boardNumber: 'Борт 12',
        model: 'Mercedes-Benz Sprinter',
        nextOrder: null,
        plateNumber: 'AA 1020 BK',
        previousOrder: null,
        serviceClass: 'standard',
        technicalStatus: 'ready',
        vehicleId: 'vehicle-12',
        warningReasons: ['short_turnaround_before'],
        warningSources: ['previous_order'],
      },
    ]])).listVehicleCandidates('order-1'),
    (error) => error instanceof ApiError
      && error.code === 'ORDERS_RESPONSE_INVALID'
      && /warning neighbour/.test(error.details.reason),
  );
});

test('HTTP orders adapter keeps a candidate selectable when optional display fields are incomplete', async () => {
  const candidates = await new HttpOrdersService(new FakeTransport([[
    {
      activeShift: { driverId: 'driver-1' },
      availability: 'available',
      blockedReason: null,
      name: 'Борт 31',
      nextOrder: { unexpected: true },
      previousOrder: null,
      registrationNumber: 'AA 3131 BK',
      vehicleId: 'vehicle-31',
    },
  ]])).listVehicleCandidates('order-1');

  assert.deepEqual(candidates, [{
    activeShift: null,
    availability: 'available',
    blockedReason: null,
    boardNumber: 'Борт 31',
    freeInterval: null,
    model: 'Модель не вказано',
    nextOrder: null,
    plateNumber: 'AA 3131 BK',
    previousOrder: null,
    serviceClass: 'standard',
    technicalStatus: 'unknown',
    vehicleId: 'vehicle-31',
    warningReasons: [],
    warningSources: [],
  }]);
});

test('HTTP orders adapter accepts a legacy nested candidates response', async () => {
  const candidates = await new HttpOrdersService(new FakeTransport([{
    candidates: [{
      availability: 'warning',
      blockedReason: null,
      vehicle: {
        id: 'vehicle-32',
        model: 'Mercedes-Benz Sprinter',
        name: 'Борт 32',
        registrationNumber: 'AA 3232 BK',
      },
      warningSources: [],
    }],
  }])).listVehicleCandidates('order-1');

  assert.equal(candidates[0].vehicleId, 'vehicle-32');
  assert.equal(candidates[0].boardNumber, 'Борт 32');
  assert.equal(candidates[0].availability, 'warning');
});

test('HTTP orders adapter accepts production activeAssignment and activeShift aliases', async () => {
  const service = new HttpOrdersService(new FakeTransport([{
    ...order,
    activeAssignment: {
      assignedAt: '2026-08-03T08:05:00.000Z',
      assignedBy: { fullName: 'Олена Кравченко', id: 'logist-1', role: 'logist' },
      confirmationExpiresAt: null,
      id: 'assignment-1',
      orderId: 'order-1',
      plannedExecutorPaymentMinor: 160000,
      status: 'confirmed',
      vehicleId: 'vehicle-12',
    },
    activeShift: {
      id: 'shift-1',
      startedAt: '2026-08-03T08:00:00.000Z',
    },
    currentDriver: { fullName: 'Олег Петренко', id: 'driver-1' },
    tripStage: 'pending_driver',
  }]));

  const detail = await service.getOrder('order-1');

  assert.equal(detail.assignment?.assignedBy.name, 'Олена Кравченко');
  assert.equal(detail.activeVehicleShift?.driver.name, 'Олег Петренко');
  assert.equal(detail.tripStage, 'pending_driver');
});

test('HTTP orders adapter sends a versioned idempotent planned assignment', async () => {
  const assignedOrder = {
    ...order,
    id: 'order / 1',
    activeAssignment: {
      assignedAt: '2026-08-03T08:05:00.000Z',
      assignedBy: { fullName: 'Олена Кравченко', id: 'logist-1', role: 'logist' },
      confirmationExpiresAt: null,
      id: 'assignment-1',
      orderId: 'order / 1',
      plannedExecutorPaymentMinor: 1600000,
      status: 'scheduled',
      vehicleId: 'vehicle-12',
    },
    financialPlan: {
      companyRemainderMinor: -350000,
      plannedExecutorPaymentMinor: 1600000,
      recordedAt: '2026-08-03T08:05:00.000Z',
      recordedBy: { id: 'logist-1', name: 'Логіст', role: 'logist' },
    },
    status: 'assigned',
    version: 3,
  };
  const transport = new FakeTransport([assignedOrder]);
  const result = await new HttpOrdersService(transport).assignVehicle('order / 1', {
    activeVehicleShift: null,
    assignedVehicle: {
      boardNumber: 'Борт 12',
      id: 'vehicle-12',
      model: 'Mercedes-Benz Sprinter',
      plateNumber: 'AA 1020 BK',
    },
    durationMinutes: 120,
    estimatedEndAt: '2026-08-03T17:20:00.000Z',
    expectedVersion: 2,
    idempotencyKey: 'assign-order-1-version-2',
    plannedExecutorPaymentMinor: 1600000,
  });

  assert.equal(result.version, 3);
  assert.equal(result.financialPlan?.companyRemainderMinor, -350000);
  assert.deepEqual(transport.requests, [{
    authenticated: true,
    body: {
      durationMinutes: 120,
      expectedVersion: 2,
      plannedExecutorPaymentMinor: 1600000,
      vehicleId: 'vehicle-12',
    },
    idempotencyKey: 'assign-order-1-version-2',
    method: 'POST',
    path: '/api/v1/logist/orders/order%20%2F%201/assignments',
  }]);
});

test('HTTP orders adapter reads the committed order from the assignment command envelope', async () => {
  const responseOrder = {
    ...order,
    activeAssignment: {
      assignedAt: '2026-08-03T08:05:00.000Z',
      assignedBy: { fullName: 'Олена Кравченко', id: 'logist-1', role: 'logist' },
      confirmationExpiresAt: null,
      id: 'assignment-1',
      orderId: 'order-1',
      status: 'scheduled',
      vehicleId: 'vehicle-12',
    },
    assignedVehicle: {
      id: 'vehicle-12',
      name: 'Mercedes',
      registrationNumber: 'AA 2222 AA',
    },
    status: 'assigned',
    version: 3,
  };
  const transport = new FakeTransport([{ order: responseOrder, processed: true }]);

  const result = await new HttpOrdersService(transport).assignVehicle('order-1', {
    activeVehicleShift: null,
    assignedVehicle: {
      boardNumber: 'Mercedes',
      id: 'vehicle-12',
      model: 'Mercedes',
      plateNumber: 'AA 2222 AA',
    },
    durationMinutes: 90,
    estimatedEndAt: '2026-08-03T16:50:00.000Z',
    expectedVersion: 2,
    idempotencyKey: 'assign-order-1-envelope',
    plannedExecutorPaymentMinor: 800,
  });

  assert.equal(result.status, 'assigned');
  assert.equal(result.assignment?.vehicleId, 'vehicle-12');
  assert.equal(result.assignedVehicle?.boardNumber, 'Mercedes');
  assert.equal(result.assignedVehicle?.plateNumber, 'AA 2222 AA');
  assert.deepEqual(transport.requests.map(({ method, path }) => ({ method, path })), [
    { method: 'POST', path: '/api/v1/logist/orders/order-1/assignments' },
  ]);
});

test('HTTP orders adapter loads the canonical order after a partial assignment response', async () => {
  const canonicalOrder = {
    ...order,
    activeAssignment: {
      assignedAt: '2026-08-03T08:05:00.000Z',
      assignedBy: { id: 'logist-1', name: 'Логіст', role: 'logist' },
      confirmationExpiresAt: null,
      id: 'assignment-1',
      orderId: 'order-1',
      plannedExecutorPaymentMinor: 800,
      status: 'scheduled',
      vehicleId: 'vehicle-12',
    },
    status: 'assigned',
    version: 3,
  };
  const transport = new FakeTransport([
    { assignmentId: 'assignment-1', status: 'scheduled' },
    canonicalOrder,
  ]);

  const result = await new HttpOrdersService(transport).assignVehicle('order-1', {
    activeVehicleShift: null,
    assignedVehicle: {
      boardNumber: 'Борт 12',
      id: 'vehicle-12',
      model: 'Mercedes-Benz Sprinter',
      plateNumber: 'AA 1020 BK',
    },
    durationMinutes: 90,
    estimatedEndAt: '2026-08-03T16:50:00.000Z',
    expectedVersion: 2,
    idempotencyKey: 'assign-order-1-partial-response',
    plannedExecutorPaymentMinor: 800,
  });

  assert.equal(result.status, 'assigned');
  assert.equal(result.assignment?.vehicleId, 'vehicle-12');
  assert.deepEqual(transport.requests.map(({ method, path }) => ({ method, path })), [
    { method: 'POST', path: '/api/v1/logist/orders/order-1/assignments' },
    { method: 'GET', path: '/api/v1/orders/order-1' },
  ]);
});

test('HTTP orders adapter rejects a stale fallback order that does not contain the committed board', async () => {
  const transport = new FakeTransport([
    { assignmentId: 'assignment-1', status: 'scheduled' },
    order,
  ]);

  await assert.rejects(
    () => new HttpOrdersService(transport).assignVehicle('order-1', {
      activeVehicleShift: null,
      assignedVehicle: {
        boardNumber: 'Борт 12',
        id: 'vehicle-12',
        model: 'Mercedes-Benz Sprinter',
        plateNumber: 'AA 1020 BK',
      },
      durationMinutes: 90,
      estimatedEndAt: '2026-08-03T16:50:00.000Z',
      expectedVersion: 2,
      idempotencyKey: 'assign-order-1-stale-fallback',
      plannedExecutorPaymentMinor: 800,
    }),
    (error) => error instanceof ApiError && error.code === 'ORDERS_RESPONSE_INVALID',
  );
});

test('HTTP orders adapter sends cancel and timeout commands for urgent waiting', async () => {
  const pendingOrder = { ...order, status: 'assigned', version: 4 };
  const transport = new FakeTransport([pendingOrder, pendingOrder]);
  const service = new HttpOrdersService(transport);

  await service.cancelPendingUrgentAssignment('order-1', {
    expectedVersion: 3,
    idempotencyKey: 'cancel-urgent-order-1-v3',
  });
  await service.timeoutPendingUrgentAssignment('order-1', {
    expectedVersion: 4,
    idempotencyKey: 'timeout-urgent-order-1-v4',
  });

  assert.deepEqual(transport.requests.map(({ body, idempotencyKey, method, path }) => ({
    body, idempotencyKey, method, path,
  })), [
    {
      body: { expectedVersion: 3 },
      idempotencyKey: 'cancel-urgent-order-1-v3',
      method: 'POST',
      path: '/api/v1/logist/orders/order-1/assignments/cancel-pending',
    },
    {
      body: { expectedVersion: 4 },
      idempotencyKey: 'timeout-urgent-order-1-v4',
      method: 'POST',
      path: '/api/v1/logist/orders/order-1/assignments/timeout',
    },
  ]);
});

test('HTTP orders adapter cancels an order through the logist server contract', async () => {
  const cancelledOrder = { ...order, status: 'cancelled', version: 3 };
  const transport = new FakeTransport([cancelledOrder]);

  const result = await new HttpOrdersService(transport).cancelOrder('order / 1', {
    expectedVersion: 2,
    idempotencyKey: 'cancel-order-1-version-2',
  });

  assert.equal(result.status, 'cancelled');
  assert.equal(result.version, 3);
  assert.deepEqual(transport.requests, [{
    authenticated: true,
    body: { expectedVersion: 2 },
    idempotencyKey: 'cancel-order-1-version-2',
    method: 'POST',
    path: '/api/v1/orders/order%20%2F%201/cancel',
  }]);
});

test('HTTP orders adapter validates the cancellation command before sending it', async () => {
  const transport = new FakeTransport([]);
  const service = new HttpOrdersService(transport);

  await assert.rejects(
    () => service.cancelOrder('order-1', { expectedVersion: 0, idempotencyKey: 'cancel-order-1' }),
    (error) => error instanceof ApiError && error.code === 'ORDERS_INPUT_INVALID',
  );
  await assert.rejects(
    () => service.cancelOrder('order-1', { expectedVersion: 2, idempotencyKey: '   ' }),
    (error) => error instanceof ApiError && error.code === 'ORDERS_INPUT_INVALID',
  );
  assert.deepEqual(transport.requests, []);
});

test('HTTP timeout reloads the canonical order after an acknowledgement-only response', async () => {
  const timedOutOrder = {
    ...order,
    assignment: {
      assignedAt: '2026-08-03T08:05:00.000Z',
      assignedBy: { id: 'logist-1', name: 'Олена Кравченко', role: 'logist' },
      confirmationExpiresAt: '2026-08-03T08:10:00.000Z',
      id: 'assignment-1',
      orderId: 'order-1',
      plannedExecutorPaymentMinor: null,
      status: 'timed_out',
      vehicleId: 'vehicle-12',
    },
    attentionReasons: [{
      code: 'driver_confirmation_timeout',
      detectedAt: '2026-08-03T08:10:00.000Z',
      details: { confirmationWindowSeconds: 10 },
      resolvedAt: null,
      resolvedBy: null,
      source: 'system',
      summary: 'Водій не підтвердив готовність протягом 10 секунд',
    }],
    status: 'waiting_logist',
    version: 5,
  };
  const transport = new FakeTransport([undefined, timedOutOrder]);

  const result = await new HttpOrdersService(transport)
    .timeoutPendingUrgentAssignment('order-1', {
      expectedVersion: 4,
      idempotencyKey: 'timeout-acknowledged-order-1-v4',
    });

  assert.equal(result.status, 'waiting_logist');
  assert.equal(result.assignment?.status, 'timed_out');
  assert.deepEqual(
    transport.requests.map(({ method, path }) => ({ method, path })),
    [
      {
        method: 'POST',
        path: '/api/v1/logist/orders/order-1/assignments/timeout',
      },
      { method: 'GET', path: '/api/v1/orders/order-1' },
    ],
  );
});

test('HTTP orders adapter sends a role-safe reassignment command', async () => {
  const reassignedOrder = {
    ...order,
    id: 'order / 1',
    activeAssignment: {
      assignedAt: '2026-08-03T08:05:00.000Z',
      assignedBy: { fullName: 'Олена Кравченко', id: 'logist-1', role: 'logist' },
      confirmationExpiresAt: null,
      id: 'assignment-2',
      orderId: 'order / 1',
      plannedExecutorPaymentMinor: 170000,
      status: 'scheduled',
      vehicleId: 'vehicle-04',
    },
    status: 'assigned',
    version: 5,
  };
  const transport = new FakeTransport([reassignedOrder]);
  const result = await new HttpOrdersService(transport).reassignVehicle('order / 1', {
    activeVehicleShift: null,
    assignedVehicle: {
      boardNumber: 'Борт 04',
      id: 'vehicle-04',
      model: 'Cadillac Escalade',
      plateNumber: 'AA 0404 BK',
    },
    durationMinutes: 120,
    estimatedEndAt: '2026-08-03T17:20:00.000Z',
    expectedVersion: 4,
    idempotencyKey: 'reassign-order-1-version-4-vehicle-04',
    plannedExecutorPaymentMinor: 170000,
    reason: 'Зміна призначення логістом',
  });

  assert.equal(result.version, 5);
  assert.deepEqual(transport.requests, [{
    authenticated: true,
    body: {
      durationMinutes: 120,
      expectedVersion: 4,
      plannedExecutorPaymentMinor: 170000,
      reason: 'Зміна призначення логістом',
      vehicleId: 'vehicle-04',
    },
    idempotencyKey: 'reassign-order-1-version-4-vehicle-04',
    method: 'POST',
    path: '/api/v1/logist/orders/order%20%2F%201/assignments/reassign',
  }]);
});

test('HTTP orders adapter confirms the current assignment review', async () => {
  const reviewedOrder = { ...order, status: 'assigned', version: 6 };
  const transport = new FakeTransport([reviewedOrder]);
  const result = await new HttpOrdersService(transport).confirmAssignmentReview('order / 1', {
    expectedVersion: 5,
    idempotencyKey: 'confirm-review-order-1-v5',
  });

  assert.equal(result.version, 6);
  assert.deepEqual(transport.requests, [{
    authenticated: true,
    body: { expectedVersion: 5 },
    idempotencyKey: 'confirm-review-order-1-v5',
    method: 'POST',
    path: '/api/v1/logist/orders/order%20%2F%201/assignments/confirm-review',
  }]);
});

test('HTTP orders adapter normalizes staging operationTypeId history changes', async () => {
  const transport = new FakeTransport([
    [
      {
        actor: { id: 'dispatcher-1', name: 'Іван Петренко', role: 'dispatcher' },
        changes: [{ after: 'operation-home', before: 'operation-morgue', field: 'operationTypeId' }],
        id: 'history-operation-type-id',
        occurredAt: '2026-08-03T12:00:00.000Z',
        orderId: 'order-1',
        statusAtChange: 'waiting_logist',
        summary: 'Тип операції змінено',
        type: 'updated',
        versionAfter: 2,
        versionBefore: 1,
      },
    ],
    operationTypes,
  ]);

  const [entry] = await new HttpOrdersService(transport).listOrderHistory('order-1');

  assert.deepEqual(entry.changes, [{
    after: 'home_carry_out',
    before: 'mortuary_pickup',
    field: 'operationType',
  }]);
  assert.deepEqual(transport.requests.map((request) => request.path), [
    '/api/v1/orders/order-1/history',
    '/api/v1/operation-types',
  ]);
});

test('HTTP orders adapter accepts board reassignment audit changes', async () => {
  const transport = new FakeTransport([[
    {
      actor: { id: 'logist-1', name: 'Олена Кравченко', role: 'logist' },
      changes: [
        { after: 'Борт 04', before: 'Борт 02', field: 'assignedVehicle' },
        { after: 'superseded', before: 'scheduled', field: 'assignmentStatus' },
      ],
      id: 'history-reassignment',
      occurredAt: '2026-08-11T09:00:00.000Z',
      orderId: 'order-1',
      statusAtChange: 'assigned',
      summary: 'Перепризначено Борт 04',
      type: 'updated',
      versionAfter: 3,
      versionBefore: 2,
    },
  ]]);

  const [entry] = await new HttpOrdersService(transport).listOrderHistory('order-1');

  assert.deepEqual(entry.changes, [
    { after: 'Борт 04', before: 'Борт 02', field: 'assignedVehicle' },
    { after: 'superseded', before: 'scheduled', field: 'assignmentStatus' },
  ]);
});

test('HTTP orders adapter keeps production assignment history with auxiliary audit fields', async () => {
  const transport = new FakeTransport([{
    data: [{
      actor: { id: 'logist-1', name: 'Test Logist', role: 'logist' },
      changes: [
        { after: 'assigned', field: 'status', before: 'waiting_logist' },
        { after: 'vehicle-12', field: 'vehicleId', before: null },
        { after: 900, field: 'plannedExecutorPaymentMinor', before: 800 },
        { after: 8100, field: 'companyRemainderMinor', before: 8200 },
        { after: [], field: 'resolvedAttentionCodes', before: [] },
      ],
      id: 'history-production-assignment',
      occurredAt: '2026-08-12T17:23:04.943Z',
      orderId: 'order-1',
      statusAtChange: 'assigned',
      summary: 'Призначено борт Mercedes',
      type: 'status_changed',
      versionAfter: 5,
      versionBefore: 4,
    }],
    meta: { requestId: 'request-1' },
  }]);

  const [entry] = await new HttpOrdersService(transport).listOrderHistory('order-1');

  assert.equal(entry.changes.length, 5);
  assert.deepEqual(entry.changes.at(-1), {
    after: [],
    before: [],
    field: 'resolvedAttentionCodes',
  });
});

test('HTTP orders adapter preserves board display labels for history presentation', async () => {
  const transport = new FakeTransport([[
    {
      actor: { id: 'logist-1', name: 'Test Logist', role: 'logist' },
      changes: [{
        after: { boardNumber: 'Борт 04', id: 'vehicle-04', model: 'Mercedes', plateNumber: 'AA 4444 AA' },
        before: { boardNumber: 'Борт 02', id: 'vehicle-02', model: 'Cadillac', plateNumber: 'AA 2222 AA' },
        field: 'vehicleId',
      }],
      id: 'history-board-labels',
      occurredAt: '2026-08-12T17:23:04.943Z',
      orderId: 'order-1',
      statusAtChange: 'assigned',
      summary: 'Призначено інший борт Mercedes',
      type: 'updated',
      versionAfter: 6,
      versionBefore: 5,
    },
  ]]);

  const [entry] = await new HttpOrdersService(transport).listOrderHistory('order-1');

  assert.deepEqual(entry.changes, [{
    after: 'vehicle-04',
    afterDisplay: 'AA 4444 AA',
    afterSecondaryDisplay: 'Mercedes',
    before: 'vehicle-02',
    beforeDisplay: 'AA 2222 AA',
    beforeSecondaryDisplay: 'Cadillac',
    field: 'vehicleId',
  }]);
});

test('HTTP orders adapter resolves operation IDs and sends idempotent create and update commands', async () => {
  const created = { ...order, id: 'order-created', publicNumber: 'PF-2026-01251', version: 1 };
  const updated = { ...order, priority: 'planned', version: 3 };
  const transport = new FakeTransport([operationTypes, created, updated]);
  const service = new HttpOrdersService(transport);
  const input = {
    clientPriceMinor: 1250000,
    customerName: ' Марія Коваль ',
    customerPhone: ' +380671234567 ',
    deceasedWeightKg: 85,
    destinationAddress: ' Київський крематорій, вул. Байкова, 16 ',
    dispatcherComment: ' Підʼїзд з двору. ',
    idempotencyKey: 'create-order-attempt-1',
    operationType: 'mortuary_pickup',
    pickupAddress: ' вул. Велика Васильківська, 102 ',
    priority: 'urgent',
    scheduledAt: '2026-08-03T15:20:00.000Z',
    serviceClass: 'vip',
  };

  const createResult = await service.createOrder(input);
  const updateResult = await service.updateOrder('order / 1', {
    ...input,
    expectedVersion: 2,
    priority: 'planned',
  });

  assert.equal(createResult.id, 'order-created');
  assert.equal(updateResult.priority, 'planned');
  assert.deepEqual(transport.requests[0], {
    authenticated: true, method: 'GET', path: '/api/v1/operation-types',
  });
  assert.deepEqual(transport.requests[1].body, {
    clientPriceMinor: 1250000,
    customerName: 'Марія Коваль',
    customerPhone: '+380671234567',
    deceasedWeightKg: 85,
    destinationAddress: 'Київський крематорій, вул. Байкова, 16',
    dispatcherComment: 'Підʼїзд з двору.',
    operationTypeId: 'operation-morgue',
    pickupAddress: 'вул. Велика Васильківська, 102',
    priority: 'urgent',
    scheduledAt: '2026-08-03T15:20:00.000Z',
    serviceClass: 'vip',
  });
  assert.equal(transport.requests[1].body.operationType, undefined);
  assert.equal(transport.requests[1].idempotencyKey, 'create-order-attempt-1');
  assert.deepEqual(transport.requests[2].body, {
    ...transport.requests[1].body,
    expectedVersion: 2,
    priority: 'planned',
  });
  assert.equal(transport.requests[2].method, 'PATCH');
  assert.equal(transport.requests[2].path, '/api/v1/orders/order%20%2F%201');
  assert.match(transport.requests[2].idempotencyKey, /^mobile-orders-update-order \/ 1-/);
});

test('HTTP create retries forward the same caller-owned idempotency key', async () => {
  const networkError = new ApiError({
    code: 'NETWORK_ERROR',
    kind: 'network',
    message: 'Response was lost.',
    retryable: true,
  });
  const created = { ...order, id: 'order-created', publicNumber: 'PF-2026-01251', version: 1 };
  const second = { ...created, id: 'order-second', publicNumber: 'PF-2026-01252' };
  const transport = new FakeTransport([operationTypes, networkError, created, second]);
  const service = new HttpOrdersService(transport);
  const input = {
    clientPriceMinor: 125000,
    customerName: 'Марія Коваль',
    customerPhone: '+380671234567',
    deceasedWeightKg: 85,
    destinationAddress: 'Крематорій',
    idempotencyKey: 'stable-create-attempt',
    operationType: 'mortuary_pickup',
    pickupAddress: 'вул. Лісова, 1',
    priority: 'planned',
    scheduledAt: '2026-08-04T10:00:00.000Z',
    serviceClass: 'standard',
  };

  await assert.rejects(() => service.createOrder(input), networkError);
  assert.equal((await service.createOrder(input)).id, 'order-created');
  assert.equal((await service.createOrder({
    ...input,
    idempotencyKey: 'new-create-attempt',
  })).id, 'order-second');

  assert.equal(transport.requests[1].idempotencyKey, 'stable-create-attempt');
  assert.equal(transport.requests[2].idempotencyKey, 'stable-create-attempt');
  assert.equal(transport.requests[3].idempotencyKey, 'new-create-attempt');
});

test('HTTP orders adapter exposes only active server operation types and reuses their IDs', async () => {
  const transport = new FakeTransport([operationTypes]);
  const service = new HttpOrdersService(transport);

  assert.deepEqual(await service.listOperationTypes(), [
    { code: 'mortuary_pickup', name: 'Забір у морг' },
    { code: 'home_carry_out', name: 'Винос з дому' },
    { code: 'cemetery_procession', name: 'Процесія на кладовище' },
  ]);
  assert.equal(transport.requests.length, 1);
});

test('HTTP orders adapter rejects invalid server data and unavailable operation types before mutation', async () => {
  const invalidTransport = new FakeTransport([[{ ...order, status: 'unknown' }]]);
  await assert.rejects(
    () => new HttpOrdersService(invalidTransport).listOrders(),
    (error) => error instanceof ApiError && error.code === 'ORDERS_RESPONSE_INVALID',
  );

  const unavailableTransport = new FakeTransport([operationTypes]);
  await assert.rejects(
    () => new HttpOrdersService(unavailableTransport).createOrder({
      clientPriceMinor: 120000,
      customerName: 'Марія Коваль',
      customerPhone: '+380671234567',
      deceasedWeightKg: 85,
      destinationAddress: 'Крематорій',
      idempotencyKey: 'create-unavailable-operation',
      operationType: 'cremation_transit',
      pickupAddress: 'вул. Лісова, 1',
      priority: 'planned',
      scheduledAt: '2026-08-04T10:00:00.000Z',
      serviceClass: 'standard',
    }),
    (error) => error instanceof ApiError && error.code === 'ORDER_OPERATION_TYPE_UNAVAILABLE',
  );
  assert.equal(unavailableTransport.requests.length, 1);
});

test('HTTP orders adapter normalizes legacy operation directory codes', async () => {
  const legacyTypes = operationTypes.map((item) => (
    item.code === 'mortuary_pickup'
      ? { ...item, code: 'morgue_pickup' }
      : item.code === 'home_carry_out'
        ? { ...item, code: 'home_carryout' }
        : item
  ));
  const transport = new FakeTransport([legacyTypes, { ...order, operationType: { ...order.operationType, code: 'home_carryout' } }]);
  const service = new HttpOrdersService(transport);

  const created = await service.createOrder({
    clientPriceMinor: 120000,
    customerName: 'Марія Коваль',
    customerPhone: '+380671234567',
    deceasedWeightKg: 85,
    destinationAddress: 'Крематорій',
    idempotencyKey: 'create-legacy-operation',
    operationType: 'home_carry_out',
    pickupAddress: 'вул. Лісова, 1',
    priority: 'planned',
    scheduledAt: '2026-08-04T10:00:00.000Z',
    serviceClass: 'standard',
  });

  assert.equal(transport.requests[1].body.operationTypeId, 'operation-home');
  assert.equal(created.operationType, 'home_carry_out');
});

test('HTTP orders adapter accepts active operation directory entries without isActive', async () => {
  const activeTypesWithoutFlag = operationTypes
    .filter((item) => item.isActive)
    .map(({ isActive: _isActive, ...item }) => item);
  const createdOrder = {
    ...order,
    operationType: {
      code: 'cemetery_procession',
      id: 'operation-cemetery',
      name: 'Процесія на кладовище',
    },
  };
  const transport = new FakeTransport([activeTypesWithoutFlag, createdOrder]);
  const service = new HttpOrdersService(transport);

  const created = await service.createOrder({
    clientPriceMinor: 500000,
    customerName: 'Марія Коваль',
    customerPhone: '+380671234567',
    deceasedWeightKg: 80,
    destinationAddress: 'Кладовище',
    idempotencyKey: 'create-active-operation',
    operationType: 'cemetery_procession',
    pickupAddress: 'вул. Лісова, 1',
    priority: 'planned',
    scheduledAt: '2026-08-04T10:00:00.000Z',
    serviceClass: 'standard',
  });

  assert.equal(transport.requests[1].body.operationTypeId, 'operation-cemetery');
  assert.equal(created.operationType, 'cemetery_procession');
});

test('HTTP orders adapter preserves transport failures for screen-specific error states', async () => {
  const notFound = new ApiError({
    code: 'NOT_FOUND',
    kind: 'not_found',
    message: 'Order is unavailable.',
    status: 404,
  });
  const transport = new FakeTransport([notFound]);

  await assert.rejects(
    () => new HttpOrdersService(transport).getOrder('missing-order'),
    (error) => error === notFound,
  );
  assert.deepEqual(transport.requests, [
    { authenticated: true, method: 'GET', path: '/api/v1/orders/missing-order' },
  ]);
});

test('HTTP orders adapter sends the expected version and preserves server version conflicts', async () => {
  const conflict = new ApiError({
    code: 'VERSION_CONFLICT',
    kind: 'conflict',
    message: 'Order was changed by another user.',
    status: 409,
  });
  const transport = new FakeTransport([operationTypes, conflict]);

  await assert.rejects(
    () => new HttpOrdersService(transport).updateOrder('order-1', {
      clientPriceMinor: 1250000,
      customerName: 'Марія Коваль',
      customerPhone: '+380671234567',
      deceasedWeightKg: 85,
      destinationAddress: 'Крематорій',
      dispatcherComment: null,
      expectedVersion: 2,
      operationType: 'mortuary_pickup',
      pickupAddress: 'вул. Лісова, 1',
      priority: 'planned',
      scheduledAt: '2026-08-04T10:00:00.000Z',
      serviceClass: 'standard',
    }),
    (error) => error === conflict,
  );
  assert.equal(transport.requests[1].body.expectedVersion, 2);
  assert.match(transport.requests[1].idempotencyKey, /^mobile-orders-update-order-1-/);
});

test('HTTP completed order preserves its historical executor independently of the current driver', async () => {
  const completion = {
    completedAt: '2026-11-18T12:00:00Z', shiftId: 'old-shift',
    driver: { id: 'deleted-driver', name: 'Олег Петренко' },
    vehicle: { id: 'old-vehicle', boardNumber: '01', name: 'Old Sprinter',
      registrationNumber: 'AA 1020 ВК', plateNumber: 'AA 1020 ВК' },
  };
  const completed = { ...order, status: 'completed', completion,
    activeVehicleShift: { id: 'new-shift', startedAt: '2026-11-18T13:00:00Z',
      driver: { id: 'new-driver', name: 'Павло Бойко' } } };
  const transport = new FakeTransport([completed, [completed]]);
  const service = new HttpOrdersService(transport);
  const detail = await service.getOrder(order.id);
  const [listed] = await service.listOrders();
  const expected = { ...completion, vehicle: {
    id: 'old-vehicle', boardNumber: '01', model: 'Old Sprinter', plateNumber: 'AA 1020 ВК',
  } };
  assert.deepEqual(detail.completion, expected);
  assert.deepEqual(listed.completion, expected);
  assert.equal(detail.activeVehicleShift.driver.id, 'new-driver');
  assert.equal(transport.requests.length, 2);
});

test('HTTP absent or invalid completion never falls back to the current shift', async () => {
  for (const completion of [undefined, null, {}, { completedAt: 'invalid' },
    { completedAt: '2026-11-18T12:00:00Z', driver: {}, vehicle: {}, shiftId: 'x' }]) {
    const service = new HttpOrdersService(new FakeTransport([{ ...order, status: 'completed', completion }]));
    const detail = await service.getOrder(order.id);
    assert.ok(detail.completion == null);
  }
});

for (const option of orderOperationOptions) {
  test(`HTTP new operation ${option.code}: directory, list, create and update`, async () => {
    const directory = orderOperationOptions.map((item, index) => ({ ...item, id: `new-type-${index}`, isActive: true }));
    const operationType = directory.find((item) => item.code === option.code);
    const response = { ...order, operationType };
    const transport = new FakeTransport([directory, [response], response, response]);
    const service = new HttpOrdersService(transport);
    assert.deepEqual(await service.listOperationTypes(), orderOperationOptions);
    assert.equal((await service.listOrders())[0].operationType, option.code);
    const input = { ...order, operationType: option.code, idempotencyKey: 'new-type-test', expectedVersion: 2 };
    assert.equal((await service.createOrder(input)).operationType, option.code);
    assert.equal((await service.updateOrder(order.id, input)).operationType, option.code);
    for (const request of transport.requests.filter((item) => item.body)) {
      assert.equal(request.body.operationTypeId, operationType.id);
      assert.equal(request.body.deceasedWeightKg, 85);
    }
  });
}

test('HTTP update retains an inactive legacy type only on its owning order', async () => {
  const directory = operationTypes.map((item) => ({ ...item, isActive: false }));
  const transport = new FakeTransport([directory, order, { ...order, version: 3 }]);
  const service = new HttpOrdersService(transport);
  assert.deepEqual(await service.listOperationTypes(), []);
  await service.updateOrder(order.id, { ...order, operationType: 'mortuary_pickup', expectedVersion: 2 });
  assert.equal(transport.requests[2].body.operationTypeId, order.operationType.id);
  const rejected = new FakeTransport([directory, order]);
  await assert.rejects(() => new HttpOrdersService(rejected).updateOrder(order.id, {
    ...order, operationType: 'cremation_transit', expectedVersion: 2,
  }), (error) => error.code === 'ORDER_OPERATION_TYPE_UNAVAILABLE');
  assert.equal(rejected.requests.length, 2);
});

test('HTTP history resolves inactive legacy IDs and new operation IDs together', async () => {
  const directory = [
    ...operationTypes.map((item) => ({ ...item, isActive: false })),
    { code: 'goods_delivery', id: 'goods-id', name: 'Доставка товару', isActive: true },
  ];
  const transport = new FakeTransport([[
    {
      id: 'operation-history', orderId: order.id, type: 'updated',
      occurredAt: '2026-12-09T10:00:00.000Z', statusAtChange: 'waiting_logist',
      actor: { id: 'qa-dispatcher', name: 'QA', role: 'dispatcher' },
      versionBefore: 2, versionAfter: 3,
      changes: [{ field: 'operationTypeId', before: 'operation-morgue', after: 'goods-id' }],
    },
  ], directory]);
  const result = await new HttpOrdersService(transport).listOrderHistory(order.id);
  assert.deepEqual(result[0].changes[0], {
    field: 'operationType', before: 'mortuary_pickup', after: 'goods_delivery',
  });
});
