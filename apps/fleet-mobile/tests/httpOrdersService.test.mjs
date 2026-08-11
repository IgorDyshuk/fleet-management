import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError } from '@project-fleet/api-client';

import { HttpOrdersService } from '../src/services/orders/httpOrdersService.ts';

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
  });
  assert.deepEqual(transport.requests, [
    { authenticated: true, method: 'GET', path: '/api/v1/orders' },
  ]);
});

test('HTTP orders adapter maps detail and complete order audit history', async () => {
  const transport = new FakeTransport([
    order,
    [
      {
        actor: { id: null, name: 'Система', role: 'system' },
        changes: [{ after: 'in_progress', before: 'assigned', field: 'status' }],
        id: 'history-new',
        occurredAt: '2026-08-03T11:00:00.000Z',
        orderId: 'order-1',
        statusAtChange: 'in_progress',
        type: 'status_changed',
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
  assert.equal(history[0].actor.id, 'system');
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
  assert.match(transport.requests[1].idempotencyKey, /^mobile-orders-create-new-/);
  assert.deepEqual(transport.requests[2].body, {
    ...transport.requests[1].body,
    expectedVersion: 2,
    priority: 'planned',
  });
  assert.equal(transport.requests[2].method, 'PATCH');
  assert.equal(transport.requests[2].path, '/api/v1/orders/order%20%2F%201');
  assert.match(transport.requests[2].idempotencyKey, /^mobile-orders-update-order \/ 1-/);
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
