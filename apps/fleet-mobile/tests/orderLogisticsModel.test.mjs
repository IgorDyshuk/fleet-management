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

test('mock orders refresh a stale soon reason when its scheduled time has passed', async () => {
  const seed = mockOrderFixtures.find((order) => order.id === 'mock-order-1241');
  assert.ok(seed);
  const scheduledAt = '2026-08-10T08:30:00.000Z';
  const service = new MockOrdersService({
    now: () => '2026-08-10T09:00:00.000Z',
    orders: [{
      ...seed,
      attentionReasons: seed.attentionReasons?.map((reason) => ({
        ...reason,
        detectedAt: '2026-08-10T07:15:00.000Z',
        details: { minutesUntilPickup: 75 },
      })),
      scheduledAt,
    }],
  });

  const refreshed = await service.getOrder(seed.id);

  assert.equal(refreshed.attentionReasons?.[0]?.code, 'pickup_overdue');
  assert.equal(refreshed.attentionReasons?.[0]?.details?.overdueMinutes, 30);
  assert.equal(refreshed.attentionReasons?.[0]?.summary, 'Час подачі минув');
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

test('logist financial plan survives a refused urgent assignment', async () => {
  const seed = mockOrderFixtures.find((order) => order.id === 'mock-order-1248');
  assert.ok(seed);
  const service = new MockOrdersService({ orders: [seed] });
  const assigned = await service.assignVehicle(seed.id, {
    activeVehicleShift: null,
    assignedVehicle: {
      boardNumber: 'Борт 04',
      id: 'logist-demo-vehicle-04',
      model: 'Mercedes-Benz Sprinter',
      plateNumber: 'AA 4404 КХ',
    },
    estimatedEndAt: '2026-08-09T16:50:00.000Z',
    expectedVersion: assignedVersion(seed),
    idempotencyKey: 'financial-plan-assignment',
    plannedExecutorPaymentMinor: 160000,
  });

  assert.equal(assigned.financialPlan?.plannedExecutorPaymentMinor, 160000);
  assert.equal(assigned.financialPlan?.companyRemainderMinor, 1090000);

  const returned = await service.rejectUrgentAssignment(
    seed.id,
    'cannot_arrive_on_time',
    null,
    'Олег Петренко',
  );
  assert.equal(returned.status, 'waiting_logist');
  assert.equal(returned.assignment, null);
  assert.equal(returned.financialPlan?.plannedExecutorPaymentMinor, 160000);
  assert.equal(returned.financialPlan?.companyRemainderMinor, 1090000);
});

test('logist can assign an order when executor payment exceeds client price', async () => {
  const seed = mockOrderFixtures.find((order) => order.id === 'mock-order-1248');
  assert.ok(seed);
  const service = new MockOrdersService({ orders: [seed] });

  const assigned = await service.assignVehicle(seed.id, {
    activeVehicleShift: null,
    assignedVehicle: {
      boardNumber: 'Борт 04',
      id: 'logist-demo-vehicle-04',
      model: 'Mercedes-Benz Sprinter',
      plateNumber: 'AA 4404 КХ',
    },
    estimatedEndAt: '2026-08-09T16:50:00.000Z',
    expectedVersion: assignedVersion(seed),
    idempotencyKey: 'financial-plan-negative-remainder',
    plannedExecutorPaymentMinor: 1_600_000,
  });

  assert.equal(assigned.assignment?.plannedExecutorPaymentMinor, 1_600_000);
  assert.equal(assigned.financialPlan?.companyRemainderMinor, -350_000);
});

test('a new board assignment resolves only reasons caused by the previous assignment', async () => {
  const assignedAt = '2026-08-10T09:00:00.000Z';
  const resolvedReasonOrders = [
    'mock-attention-driver-rejected',
    'mock-attention-timeout',
    'mock-attention-resource',
    'mock-attention-conflict',
    'mock-attention-manual',
  ];
  const retainedReasonOrders = [
    'mock-attention-overdue',
    'mock-attention-soon',
  ];

  for (const orderId of resolvedReasonOrders) {
    const seed = mockOrderFixtures.find((order) => order.id === orderId);
    assert.ok(seed, `missing ${orderId}`);
    const service = new MockOrdersService({ now: () => assignedAt, orders: [seed] });
    const assigned = await assignAttentionOrder(service, seed, `resolve-${orderId}`);

    assert.equal(assigned.status, 'assigned');
    assert.equal(assigned.attentionReasons?.[0].resolvedAt, assignedAt);
    assert.deepEqual(assigned.attentionReasons?.[0].resolvedBy, {
      id: 'mock-logist-olena',
      name: 'Олена Кравченко',
      role: 'logist',
    });
  }

  for (const orderId of retainedReasonOrders) {
    const seed = mockOrderFixtures.find((order) => order.id === orderId);
    assert.ok(seed, `missing ${orderId}`);
    const service = new MockOrdersService({ now: () => assignedAt, orders: [seed] });
    const assigned = await assignAttentionOrder(service, seed, `retain-${orderId}`);

    assert.equal(assigned.status, 'assigned');
    assert.equal(assigned.attentionReasons?.[0].resolvedAt, null);
    assert.equal(assigned.attentionReasons?.[0].resolvedBy, null);
  }
});

test('reassignment resolves order changes but keeps independent time attention active', async () => {
  const seed = mockOrderFixtures.find((order) => order.id === 'mock-order-1247');
  assert.ok(seed);
  const service = new MockOrdersService({
    now: () => '2026-08-10T09:00:00.000Z',
    orders: [{
      ...seed,
      attentionReasons: [
        {
          code: 'order_changed',
          detectedAt: '2026-08-10T08:30:00.000Z',
          details: { changedFields: 'scheduledAt' },
          resolvedAt: null,
          resolvedBy: null,
          source: 'dispatcher',
          summary: 'Критичні дані замовлення змінилися після призначення',
        },
        {
          code: 'pickup_overdue',
          detectedAt: '2026-08-10T08:40:00.000Z',
          details: { overdueMinutes: 20 },
          resolvedAt: null,
          resolvedBy: null,
          source: 'system',
          summary: 'Час подачі минув',
        },
      ],
    }],
  });
  const current = await service.getOrder(seed.id);
  const reassigned = await service.assignVehicle(seed.id, {
    activeVehicleShift: null,
    assignedVehicle: {
      boardNumber: 'Борт 04',
      id: 'logist-demo-vehicle-04',
      model: 'Mercedes-Benz Sprinter',
      plateNumber: 'AA 4404 КХ',
    },
    estimatedEndAt: '2026-08-11T12:00:00.000Z',
    expectedVersion: current.version,
    idempotencyKey: 'reassign-review-and-time-attention',
    plannedExecutorPaymentMinor: 170000,
  });

  assert.equal(reassigned.attentionReasons?.find((reason) => reason.code === 'order_changed')?.resolvedAt, '2026-08-10T09:00:00.000Z');
  assert.equal(reassigned.attentionReasons?.find((reason) => reason.code === 'pickup_overdue')?.resolvedAt, null);
});

test('a logist can reassign only before the trip starts and the previous attempt stays in history', async () => {
  const seed = mockOrderFixtures.find((order) => order.id === 'mock-order-1247');
  assert.ok(seed);
  const service = new MockOrdersService({ now: () => '2026-08-10T09:00:00.000Z', orders: [seed] });
  const current = await service.getOrder(seed.id);

  const reassigned = await service.assignVehicle(seed.id, {
    activeVehicleShift: null,
    assignedVehicle: {
      boardNumber: 'Борт 04',
      id: 'logist-demo-vehicle-04',
      model: 'Mercedes-Benz Sprinter',
      plateNumber: 'AA 4404 КХ',
    },
    estimatedEndAt: '2026-08-11T12:00:00.000Z',
    expectedVersion: current.version,
    idempotencyKey: 'reassign-before-start',
    plannedExecutorPaymentMinor: 170000,
  });

  assert.equal(reassigned.status, 'assigned');
  assert.equal(reassigned.assignment?.status, 'scheduled');
  assert.equal(reassigned.assignedVehicle?.id, 'logist-demo-vehicle-04');
  assert.equal(reassigned.version, current.version + 1);
  const history = await service.listOrderHistory(seed.id);
  assert.equal(history[0]?.summary, 'Перепризначено Борт 04');
  assert.deepEqual(history[0]?.changes, [
    {
      after: 'Борт 04',
      afterDisplay: 'AA 4404 КХ',
      afterSecondaryDisplay: 'Mercedes-Benz Sprinter',
      before: 'Борт 02',
      beforeDisplay: 'AA 3344 МР',
      beforeSecondaryDisplay: 'Cadillac Escalade',
      field: 'assignedVehicle',
    },
    { after: 'superseded', before: 'scheduled', field: 'assignmentStatus' },
  ]);

  const inProgress = mockOrderFixtures.find((order) => order.id === 'mock-order-1246');
  assert.ok(inProgress);
  const inProgressService = new MockOrdersService({ orders: [inProgress] });
  await assert.rejects(
    () => inProgressService.assignVehicle(inProgress.id, {
      activeVehicleShift: null,
      assignedVehicle: reassigned.assignedVehicle,
      estimatedEndAt: inProgress.scheduledEndAt,
      expectedVersion: inProgress.version,
      idempotencyKey: 'cannot-reassign-started-trip',
    }),
    { code: 'ORDER_ASSIGNMENT_NOT_ALLOWED' },
  );
});

test('assignment review resolves only order changes and an in-progress report keeps the board in place', async () => {
  const planned = mockOrderFixtures.find((order) => order.id === 'mock-order-1247');
  const inProgress = mockOrderFixtures.find((order) => order.id === 'mock-order-1246');
  assert.ok(planned && inProgress);
  const orderChanged = {
    code: 'order_changed',
    detectedAt: '2026-08-10T08:50:00.000Z',
    details: { changedFields: 'pickupAddress' },
    resolvedAt: null,
    resolvedBy: null,
    source: 'dispatcher',
    summary: 'Маршрут змінено',
  };
  const pickupOverdue = {
    code: 'pickup_overdue',
    detectedAt: '2026-08-10T08:55:00.000Z',
    details: { overdueMinutes: 5 },
    resolvedAt: null,
    resolvedBy: null,
    source: 'system',
    summary: 'Час подачі минув',
  };
  const service = new MockOrdersService({
    now: () => '2026-08-10T09:00:00.000Z',
    orders: [{ ...planned, attentionReasons: [orderChanged, pickupOverdue] }, inProgress],
  });
  const reviewed = await service.confirmAssignmentReview(planned.id, {
    expectedVersion: planned.version,
    idempotencyKey: 'confirm-order-changed-review',
  });
  assert.equal(reviewed.status, 'assigned');
  assert.equal(reviewed.assignedVehicle?.id, planned.assignedVehicle?.id);
  assert.equal(reviewed.attentionReasons?.[0]?.resolvedAt, '2026-08-10T09:00:00.000Z');
  assert.equal(reviewed.attentionReasons?.[1]?.code, 'pickup_overdue');
  assert.equal(reviewed.attentionReasons?.[1]?.resolvedAt, null);

  const reported = await service.reportInProgressProblem(inProgress.id, {
    expectedVersion: inProgress.version,
    idempotencyKey: 'report-in-progress-problem',
  });
  assert.equal(reported.status, 'in_progress');
  assert.equal(reported.assignedVehicle?.id, inProgress.assignedVehicle?.id);
  assert.equal(reported.attentionReasons?.at(-1)?.code, 'manual_attention');
  const repeated = await service.reportInProgressProblem(inProgress.id, {
    expectedVersion: inProgress.version,
    idempotencyKey: 'report-in-progress-problem',
  });
  assert.equal(repeated.version, reported.version);
});

const assignedVersion = (order) => order.version ?? 1;

const assignAttentionOrder = async (service, order, idempotencyKey) => {
  const current = await service.getOrder(order.id);
  return service.assignVehicle(
    order.id,
    {
      activeVehicleShift: null,
      assignedVehicle: {
        boardNumber: 'Борт 04',
        id: 'logist-demo-vehicle-04',
        model: 'Mercedes-Benz Sprinter',
        plateNumber: 'AA 4404 КХ',
      },
      estimatedEndAt: '2026-08-10T10:30:00.000Z',
      expectedVersion: assignedVersion(current),
      idempotencyKey,
    },
  );
};
