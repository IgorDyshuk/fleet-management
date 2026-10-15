import assert from 'node:assert/strict';
import test from 'node:test';

import { mockDemoAccounts } from '../src/services/auth/mockAuthService.ts';
import { groupLogistQueueOrders } from '../src/features/logist/logistQueueModel.ts';
import { createMockScenario } from '../src/services/mock/createMockScenario.ts';
import { sharedMockOrderFixtures } from '../src/services/orders/mockOrderFixtures.ts';
import { MemorySessionStorage } from '../src/services/storage/memorySessionStorage.ts';

const device = {
  appVersion: '1.0.0',
  buildNumber: '1',
  installationId: 'mock-scenario-test',
  platform: 'ios',
};

const driverAccount = mockDemoAccounts.find((account) => account.role === 'driver');

if (!driverAccount) {
  throw new Error('A driver mock account is required for the shared scenario tests.');
}

test('shared mock seed contains attention plus extra urgent and planned mass orders', async () => {
  const scenario = createMockScenario(new MemorySessionStorage(), {
    orders: sharedMockOrderFixtures,
  });
  const orders = await scenario.ordersService.listOrders();

  assert.equal(orders.length, 9);
  assert.equal(orders.filter((order) => order.attentionReasons?.length).length, 1);
  assert.equal(orders.filter((order) => order.priority === 'urgent').length, 3);
  assert.equal(
    orders.filter(
      (order) =>
        order.priority === 'planned' &&
        !(order.attentionReasons?.length),
    ).length, 5,
  );

  const queue = groupLogistQueueOrders(orders);
  assert.deepEqual(
    {
      attention: queue.attention.length,
      planned: queue.planned.length,
      urgent: queue.urgent.length,
    },
    { attention: 1, planned: 2, urgent: 1 },
  );
  assert.deepEqual(
    orders
      .filter((order) => order.status === 'assigned')
      .map((order) => order.priority)
      .sort(),
    ['planned', 'planned', 'urgent', 'urgent'],
  );
});

test('admin overview mock shows only the approved logist event cards with their operational context', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  const overview = await scenario.adminOverviewService.getOverview();

  assert.deepEqual(
    overview.recentEvents.slice(0, 4).map((event) => event.title),
    [
      'Призначив борт на замовлення',
      'Перепризначив борт',
      'Повернув замовлення в чергу',
      'Вивів борт з ремонту',
    ],
  );
  assert.deepEqual(
    overview.attentionEvents.map((event) => event.id),
    [
      'attention-review-vehicle-repair',
      'attention-review-pickup-overdue',
      'attention-review-resource-unavailable',
    ],
  );
  assert.equal(
    overview.recentEvents[0]?.description,
    'Логіст Олена Кравченко · PF-2026-01248\nCadillac Escalade · AA 3344 МР',
  );
  assert.equal(
    overview.recentEvents[1]?.description,
    'Логіст Олена Кравченко · PF-2026-01247\nCadillac Escalade · AA 3344 МР → Renault Trafic · AA 5566 ОС',
  );
  assert.equal(
    overview.recentEvents[2]?.description,
    'Логіст Олена Кравченко · PF-2026-01253\nВодій відхилив призначення · Попередній борт: Cadillac Escalade · AA 3344 МР',
  );
  assert.equal(
    overview.recentEvents[3]?.description,
    'Логіст Олена Кравченко · Renault Trafic · AA 5566 ОС\nБорт знову доступний для призначення',
  );
  assert.deepEqual(
    overview.recentEvents.slice(0, 4).map((event) => event.targetType),
    ['order', 'order', 'order', 'vehicle'],
  );
  assert.equal(overview.recentEvents.length, 12);
  assert.deepEqual(
    overview.recentEvents.filter((event) => event.showInOverview === false).map((event) => event.title),
    [
      'Оновив дані користувача',
      'Вивів борт з роботи',
      'Створив замовлення',
      'Оновив дані замовлення',
      'Скасував замовлення',
      'Статус рейсу змінено',
      'Завершив рейс',
      'Повідомив про несправність борта',
    ],
  );
});

test('shared mock scenario provisions a user created by admin for first login', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  const created = await scenario.adminUsersService.createUser({
    email: null,
    fullName: 'Тестовий Водій',
    phone: '+380671234567',
    role: 'driver',
  });

  const firstLogin = await scenario.authService.login({
    device,
    login: '+380671234567',
    password: created.temporaryPassword,
  });
  assert.equal(firstLogin.status, 'password_change_required');

  const completed = await scenario.authService.completeFirstLogin({
    newPassword: 'Personal2026!',
  });
  assert.equal(completed.id, created.user.id);
  assert.equal(completed.role, 'driver');
  assert.equal(completed.mustChangePassword, false);
});

test('shared mock scenario synchronizes a driver shift and breakdown to people, vehicles and overview', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  await scenario.authService.login({
    device,
    login: driverAccount.login,
    password: driverAccount.password,
  });

  const initialSnapshot = await scenario.driverService.getBootstrapState();
  const initialShift = initialSnapshot.shifts.find(
    (candidate) => candidate.driverId === driverAccount.userId && candidate.status === 'active',
  );
  assert.ok(initialShift, 'The driver demo starts with an active shift.');
  assert.ok(
    initialSnapshot.trips.some(
      (trip) =>
        trip.vehicleId === initialShift.vehicleId &&
        ['assigned', 'departed_to_pickup'].includes(trip.status),
    ),
    'The driver demo starts with a visible order-derived trip.',
  );

  await scenario.driverService.reportBreakdown(initialShift.id, 'engine');
  const shift = await scenario.driverService.startShift('admin-vehicle-03');
  const onShiftVehicle = await scenario.adminVehiclesService.getVehicle('admin-vehicle-03');
  const onShiftDriver = await scenario.adminUsersService.getUserById(
    'admin-worker-driver-1',
  );

  assert.equal(onShiftVehicle.status, 'in_use');
  assert.equal(onShiftVehicle.activeShift?.id, shift.id);
  assert.equal(onShiftDriver?.systemStatus, 'on_shift');
  assert.deepEqual(onShiftDriver?.activeShift?.vehicle, {
    id: 'admin-vehicle-03',
    name: 'Renault Trafic',
    registrationNumber: 'AA 5566 ОС',
  });

  await scenario.driverService.reportBreakdown(shift.id, 'engine');

  const maintenanceVehicle = await scenario.adminVehiclesService.getVehicle(
    'admin-vehicle-03',
  );
  const availableToDriver = await scenario.driverService.getBootstrapState();
  const offShiftDriver = await scenario.adminUsersService.getUserById(
    'admin-worker-driver-1',
  );
  const overview = await scenario.adminOverviewService.getOverview();

  assert.equal(maintenanceVehicle.status, 'maintenance');
  assert.equal(maintenanceVehicle.activeShift, null);
  assert.equal(maintenanceVehicle.assignedDriver, null);
  assert.equal(offShiftDriver?.activeShift, null);
  assert.equal(offShiftDriver?.systemStatus, 'offline');
  assert.equal(
    availableToDriver.shifts.some(
      (candidate) =>
        candidate.driverId === driverAccount.userId && candidate.status === 'active',
    ),
    false,
  );
  assert.equal(
    availableToDriver.vehicles.find((vehicle) => vehicle.id === 'admin-vehicle-03')
      ?.operationalStatus,
    'repair',
  );
  assert.ok(
    overview.attentionEvents.some(
      (event) => event.targetId === 'admin-vehicle-03' && event.badge === 'Ремонт',
    ),
  );
});

test('a board breakdown returns its unfinished orders and leaves other boards untouched', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());

  await scenario.ordersService.releaseFutureVehicleAssignments('admin-vehicle-02', {
    breakdownReason: 'engine',
  });

  const returned = await scenario.ordersService.getOrder('mock-order-1247');
  const untouched = await scenario.ordersService.getOrder('mock-order-1246');

  assert.equal(returned.status, 'waiting_logist');
  assert.equal(returned.assignedVehicle, null);
  assert.equal(returned.activeVehicleShift, null);
  assert.equal(returned.assignment, null);
  assert.equal(returned.attentionReasons?.[0]?.code, 'resource_unavailable');
  assert.ok(returned.attentionReasons?.some((reason) => reason.code === 'resource_unavailable' && reason.details?.breakdownReason === 'engine'));
  assert.equal(untouched.status, 'in_progress');
  assert.equal(untouched.assignedVehicle?.id, 'admin-vehicle-01');
});

test('breakdown after departure returns the active order to the queue in both projections', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  const snapshot = await scenario.fleetService.getSnapshot();
  const shift = snapshot.shifts.find((item) => item.vehicleId === 'admin-vehicle-01' && item.status === 'active');
  assert.ok(shift);
  const before = await scenario.ordersService.getOrder('mock-order-1246');
  assert.equal(before.status, 'in_progress');
  const terminalBefore = (await scenario.ordersService.listOrders()).filter((item) => ['completed', 'cancelled'].includes(item.status));
  await scenario.fleetService.reportBreakdown(shift.driverId, shift.id, 'engine');
  const returned = await scenario.ordersService.getOrder(before.id);
  assert.equal(returned.status, 'waiting_logist');
  assert.equal(returned.assignedVehicle, null);
  assert.equal(returned.activeVehicleShift, null);
  assert.equal(returned.assignment, null);
  assert.ok(returned.attentionReasons?.some((reason) => reason.code === 'resource_unavailable' && reason.details?.breakdownReason === 'engine'));
  const after = await scenario.fleetService.getSnapshot();
  assert.equal(after.shifts.find((item) => item.id === shift.id).status, 'completed');
  const releasedTrips = after.trips.filter((item) => item.orderId === before.id);
  assert.ok(releasedTrips.length > 0);
  assert.ok(releasedTrips.every((item) => ['reassignment', 'cancelled'].includes(item.status)));
  assert.deepEqual((await scenario.ordersService.listOrders()).filter((item) => ['completed', 'cancelled'].includes(item.status)), terminalBefore);
});

test('shared mock scenario reflects admin vehicle availability in the driver vehicle picker', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  const vehicle = await scenario.adminVehiclesService.getVehicle('admin-vehicle-03');
  await scenario.adminVehiclesService.startMaintenance(
    vehicle.id,
    { expectedVersion: vehicle.version, reason: 'electrical' },
    { idempotencyKey: 'scenario-maintenance-01' },
  );

  const snapshot = await scenario.driverService.getBootstrapState().catch(() => null);
  assert.equal(snapshot, null, 'Driver reads require an authenticated user.');

  await scenario.authService.login({
    device,
    login: driverAccount.login,
    password: driverAccount.password,
  });
  const authenticatedSnapshot = await scenario.driverService.getBootstrapState();
  assert.equal(
    authenticatedSnapshot.vehicles.find((candidate) => candidate.id === vehicle.id)
      ?.operationalStatus,
    'repair',
  );
});

test('shared mock scenario reflects an admin vehicle assignment in the assigned driver account', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  const vehicle = await scenario.adminVehiclesService.getVehicle('admin-vehicle-03');

  await scenario.adminVehiclesService.assignDriver(
    vehicle.id,
    {
      assignedDriver: { fullName: 'Олег Петренко', id: 'admin-worker-driver-1' },
      expectedVersion: vehicle.version,
    },
    { idempotencyKey: 'scenario-assign-driver-01' },
  );

  await scenario.authService.login({
    device,
    login: driverAccount.login,
    password: driverAccount.password,
  });
  const assignedSnapshot = await scenario.driverService.getBootstrapState();
  assert.equal(
    assignedSnapshot.users.find((user) => user.id === 'user-driver-1')
      ?.lastVehicleId,
    vehicle.id,
  );

  const assignedVehicle = await scenario.adminVehiclesService.getVehicle(vehicle.id);
  await scenario.adminVehiclesService.assignDriver(
    vehicle.id,
    { assignedDriver: null, expectedVersion: assignedVehicle.version },
    { idempotencyKey: 'scenario-unassign-driver-01' },
  );

  const unassignedSnapshot = await scenario.driverService.getBootstrapState();
  assert.equal(
    unassignedSnapshot.users.find((user) => user.id === 'user-driver-1')
      ?.lastVehicleId,
    null,
  );
});

test('shared mock scenario keeps the name of a driver who occupies another available vehicle', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());

  await scenario.authService.login({
    device,
    login: driverAccount.login,
    password: driverAccount.password,
  });

  const snapshot = await scenario.driverService.getBootstrapState();
  const occupiedVehicle = snapshot.vehicles.find(
    (vehicle) => vehicle.id === 'admin-vehicle-02',
  );

  assert.equal(occupiedVehicle?.operationalStatus, 'ready');
  assert.equal(occupiedVehicle?.assignedDriverId, 'admin-worker-driver-3');
  assert.equal(
    snapshot.users.find((user) => user.id === occupiedVehicle?.assignedDriverId)
      ?.fullName,
    'Катерина Мельник',
  );
});

test('shared mock scenario links logist urgent assignment to the active driver lifecycle', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  const before = await scenario.ordersService.getOrder('mock-order-1248');
  const fleet = await scenario.driverService.getBootstrapState().catch(() => null);
  assert.equal(fleet, null, 'Fleet data remains protected before driver login.');

  const accounts = scenario.authService.listDemoAccounts();
  const driverAccountForBoard = accounts.find(
    (account) => account.userId === 'logist-demo-driver-04',
  );
  assert.ok(driverAccountForBoard, 'Every active mock driver has a demo account.');

  const assigned = await scenario.ordersService.assignVehicle(before.id, {
    activeVehicleShift: {
      driver: { id: driverAccountForBoard.userId, name: driverAccountForBoard.fullName },
      id: 'shift-logist-demo-04',
      startedAt: new Date(Date.now() - 3 * 60 * 60_000).toISOString(),
    },
    assignedVehicle: {
      boardNumber: 'Борт 04',
      id: 'logist-demo-vehicle-04',
      model: 'VIP',
      plateNumber: 'AA 4404 КХ',
    },
    estimatedEndAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
    expectedVersion: before.version,
    idempotencyKey: 'scenario-linked-urgent-assignment',
  });

  assert.equal(assigned.assignment?.status, 'pending_driver');
  assert.ok(assigned.assignment?.confirmationExpiresAt);

  await scenario.authService.login({
    device,
    login: driverAccountForBoard.login,
    password: driverAccountForBoard.password,
  });
  const pendingSnapshot = await scenario.driverService.getBootstrapState();
  const pendingTrip = pendingSnapshot.trips.find((trip) => trip.orderId === assigned.id);
  assert.equal(pendingTrip?.status, 'pending_driver');
  assert.equal(
    pendingTrip?.confirmationExpiresAt,
    assigned.assignment?.confirmationExpiresAt,
  );

  await scenario.driverService.acceptUrgentTrip(pendingTrip.id);
  const confirmed = await scenario.ordersService.getOrder(assigned.id);
  assert.equal(confirmed.assignment?.status, 'confirmed');
  assert.equal(confirmed.status, 'assigned');

  for (let step = 0; step < 4; step += 1) {
    await scenario.driverService.advanceTrip(pendingTrip.id);
  }
  const completed = await scenario.ordersService.getOrder(assigned.id);
  assert.equal(completed.status, 'completed');
  assert.equal(completed.tripStage, 'completed');
  assert.equal(completed.assignment?.status, 'completed');
  assert.equal(completed.completion?.driver.id, driverAccountForBoard.userId);
  assert.equal(completed.completion?.driver.name, driverAccountForBoard.fullName);
  assert.equal(completed.completion?.shiftId, 'shift-logist-demo-04');
  assert.equal(completed.completion?.vehicle.id, 'logist-demo-vehicle-04');
  assert.equal(completed.completion?.vehicle.plateNumber, 'AA 4404 КХ');
  assert.ok(completed.completion?.completedAt);
  assert.ok((await scenario.ordersService.listOrderHistory(assigned.id)).length >= 6);
});

test('shared mock scenario closes the driver offer when logist cancels pending assignment', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  const before = await scenario.ordersService.getOrder('mock-order-1248');
  const account = scenario.authService.listDemoAccounts().find(
    (candidate) => candidate.userId === 'logist-demo-driver-04',
  );
  assert.ok(account);

  const assigned = await scenario.ordersService.assignVehicle(before.id, {
    activeVehicleShift: {
      driver: { id: account.userId, name: account.fullName },
      id: 'shift-logist-demo-04-cancel',
      startedAt: new Date(Date.now() - 3 * 60 * 60_000).toISOString(),
    },
    assignedVehicle: {
      boardNumber: 'Борт 04',
      id: 'logist-demo-vehicle-04',
      model: 'VIP',
      plateNumber: 'AA 4404 КХ',
    },
    estimatedEndAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
    expectedVersion: before.version,
    idempotencyKey: 'scenario-logist-cancel-pending',
  });
  await scenario.authService.login({ device, login: account.login, password: account.password });
  const pendingTrip = (await scenario.driverService.getBootstrapState()).trips.find(
    (trip) => trip.orderId === assigned.id,
  );
  assert.equal(pendingTrip?.status, 'pending_driver');

  const cancelled = await scenario.ordersService.cancelPendingUrgentAssignment(assigned.id, {
    expectedVersion: assigned.version,
    idempotencyKey: 'scenario-logist-cancel-pending-command',
  });
  assert.equal(cancelled.status, 'waiting_logist');
  assert.equal(cancelled.attentionReasons?.at(-1)?.details?.action, 'pending_assignment_cancelled');

  const snapshot = await scenario.driverService.getBootstrapState();
  assert.equal(
    snapshot.trips.find((trip) => trip.id === pendingTrip?.id)?.status,
    'cancelled',
  );
});

test('shared mock scenario removes an in-progress trip when logist cancels its order', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  const before = await scenario.ordersService.getOrder('mock-order-1248');
  const account = scenario.authService.listDemoAccounts().find(
    (candidate) => candidate.userId === 'logist-demo-driver-04',
  );
  assert.ok(account);

  const assigned = await scenario.ordersService.assignVehicle(before.id, {
    activeVehicleShift: {
      driver: { id: account.userId, name: account.fullName },
      id: 'shift-logist-demo-04-cancel-in-progress',
      startedAt: new Date(Date.now() - 3 * 60 * 60_000).toISOString(),
    },
    assignedVehicle: {
      boardNumber: 'Борт 04',
      id: 'logist-demo-vehicle-04',
      model: 'VIP',
      plateNumber: 'AA 4404 КХ',
    },
    estimatedEndAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
    expectedVersion: before.version,
    idempotencyKey: 'scenario-logist-cancel-in-progress-assignment',
  });
  await scenario.authService.login({
    device,
    login: account.login,
    password: account.password,
  });
  const pendingTrip = (await scenario.driverService.getBootstrapState()).trips.find(
    (trip) => trip.orderId === assigned.id,
  );
  assert.ok(pendingTrip);
  await scenario.driverService.acceptUrgentTrip(pendingTrip.id);
  await scenario.driverService.advanceTrip(pendingTrip.id);

  const inProgress = await scenario.ordersService.getOrder(assigned.id);
  assert.equal(inProgress.status, 'in_progress');
  const cancelled = await scenario.ordersService.cancelOrder(assigned.id, {
    expectedVersion: inProgress.version,
    idempotencyKey: `scenario-cancel-order-${assigned.id}-${inProgress.version}`,
  });

  assert.equal(cancelled.status, 'cancelled');
  const snapshot = await scenario.driverService.getBootstrapState();
  assert.equal(
    snapshot.trips.find((trip) => trip.id === pendingTrip.id)?.status,
    'cancelled',
  );
});

test('shared mock scenario projects a planned assignment to the same order list used by every role', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  const before = await scenario.ordersService.getOrder('mock-order-1239');
  const events = [];
  const unsubscribe = scenario.ordersService.subscribe((order, type) => {
    if (order.id === before.id) events.push({ order, type });
  });

  const assigned = await scenario.ordersService.assignVehicle(before.id, {
    activeVehicleShift: null,
    assignedVehicle: {
      boardNumber: 'Борт 02',
      id: 'admin-vehicle-02',
      model: 'Cadillac Escalade',
      plateNumber: 'AA 3344 МР',
    },
    estimatedEndAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
    expectedVersion: before.version,
    idempotencyKey: 'scenario-shared-planned-assignment',
    plannedExecutorPaymentMinor: 160000,
  });

  unsubscribe();
  assert.equal(assigned.status, 'assigned');
  assert.equal(assigned.assignment?.status, 'scheduled');
  assert.equal((await scenario.ordersService.listOrders()).find((order) => order.id === before.id)?.version, assigned.version);
  assert.ok(events.some((event) => event.type === 'order.status_changed'));
  const fleet = await scenario.driverService.getBootstrapState().catch(() => null);
  assert.equal(fleet, null, 'Fleet reads remain protected until a driver account logs in.');
});

test('shared mock scenario returns a rejected urgent order once to logist attention', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  const before = await scenario.ordersService.getOrder('mock-order-1248');
  const account = scenario.authService.listDemoAccounts().find(
    (candidate) => candidate.userId === 'logist-demo-driver-05',
  );
  assert.ok(account);

  const assigned = await scenario.ordersService.assignVehicle(before.id, {
    activeVehicleShift: {
      driver: { id: account.userId, name: account.fullName },
      id: 'shift-logist-demo-05',
      startedAt: new Date(Date.now() - 4 * 60 * 60_000).toISOString(),
    },
    assignedVehicle: {
      boardNumber: 'Борт 05', id: 'logist-demo-vehicle-05', model: 'VIP', plateNumber: 'AA 5505 КХ',
    },
    estimatedEndAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
    expectedVersion: before.version,
    idempotencyKey: 'scenario-linked-rejection-assignment',
  });
  await scenario.authService.login({ device, login: account.login, password: account.password });
  const trip = (await scenario.driverService.getBootstrapState()).trips.find(
    (candidate) => candidate.orderId === assigned.id,
  );
  assert.ok(trip);
  await scenario.driverService.rejectUrgentTrip(trip.id, 'cannot_arrive_on_time');

  const returned = await scenario.ordersService.getOrder(assigned.id);
  assert.equal(returned.status, 'waiting_logist');
  assert.equal(returned.assignedVehicle, null);
  assert.equal(returned.activeVehicleShift, null);
  assert.equal(returned.attentionReasons?.filter((reason) => reason.resolvedAt === null).length, 1);
  assert.equal(returned.attentionReasons?.[0]?.code, 'driver_rejected');
});

test('shared mock creates a new driver offer identity after urgent reassignment', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  const before = await scenario.ordersService.getOrder('mock-order-1248');
  const account = scenario.authService.listDemoAccounts().find(
    (candidate) => candidate.userId === 'logist-demo-driver-05',
  );
  assert.ok(account);
  const assignmentInput = (expectedVersion, idempotencyKey) => ({
    activeVehicleShift: {
      driver: { id: account.userId, name: account.fullName },
      id: 'shift-logist-demo-05',
      startedAt: new Date(Date.now() - 4 * 60 * 60_000).toISOString(),
    },
    assignedVehicle: {
      boardNumber: 'Борт 05', id: 'logist-demo-vehicle-05', model: 'VIP', plateNumber: 'AA 5505 КХ',
    },
    estimatedEndAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
    expectedVersion,
    idempotencyKey,
  });
  const firstAssignment = await scenario.ordersService.assignVehicle(
    before.id,
    assignmentInput(before.version, 'scenario-reassigned-urgent-first'),
  );

  await scenario.authService.login({ device, login: account.login, password: account.password });
  const firstTrip = (await scenario.driverService.getBootstrapState()).trips.find(
    (candidate) => candidate.orderId === firstAssignment.id && candidate.status === 'pending_driver',
  );
  assert.ok(firstTrip);
  await scenario.driverService.rejectUrgentTrip(firstTrip.id, 'cannot_arrive_on_time');

  const returned = await scenario.ordersService.getOrder(firstAssignment.id);
  const secondAssignment = await scenario.ordersService.assignVehicle(
    returned.id,
    assignmentInput(returned.version, 'scenario-reassigned-urgent-second'),
  );
  const secondTrip = (await scenario.driverService.getBootstrapState()).trips.find(
    (candidate) => candidate.orderId === secondAssignment.id && candidate.status === 'pending_driver',
  );

  assert.ok(secondTrip);
  assert.notEqual(secondTrip.id, firstTrip.id);
  assert.equal(secondTrip.assignmentId, secondAssignment.assignment?.id);
});

test('confirmed board breakdown rejects the urgent order once and takes the board out of service', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  const before = await scenario.ordersService.getOrder('mock-order-1248');
  const account = driverAccount;

  const assigned = await scenario.ordersService.assignVehicle(before.id, {
    activeVehicleShift: {
      driver: { id: account.userId, name: account.fullName },
      id: 'shift-driver-42',
      startedAt: new Date(Date.now() - 30 * 60_000).toISOString(),
    },
    assignedVehicle: {
      boardNumber: 'Mercedes-Benz Sprinter',
      id: 'admin-vehicle-01',
      model: 'Стандартний',
      plateNumber: 'AA 1020 ВК',
    },
    estimatedEndAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
    expectedVersion: before.version,
    idempotencyKey: 'scenario-breakdown-urgent-assignment',
  });
  await scenario.authService.login({ device, login: account.login, password: account.password });
  const trip = (await scenario.driverService.getBootstrapState()).trips.find(
    (candidate) => candidate.orderId === assigned.id,
  );
  assert.ok(trip);

  const completedShift = await scenario.driverService.reportUrgentTripVehicleProblem(
    trip.id,
    'engine',
  );
  assert.equal(completedShift.endReason, 'breakdown');
  assert.equal(completedShift.status, 'completed');

  const returned = await scenario.ordersService.getOrder(assigned.id);
  const activeReasons = returned.attentionReasons?.filter((reason) => reason.resolvedAt === null);
  assert.equal(returned.status, 'waiting_logist');
  assert.equal(returned.assignedVehicle, null);
  assert.equal(returned.activeVehicleShift, null);
  assert.equal(activeReasons?.length, 1);
  assert.equal(activeReasons?.[0]?.code, 'resource_unavailable');
  assert.equal(activeReasons?.[0]?.summary, 'Борт став несправним — потрібне нове призначення');
  assert.equal(activeReasons?.[0]?.details?.driverRejectionReason, 'vehicle_problem');
  assert.equal(activeReasons?.[0]?.details?.breakdownReason, 'engine');

  const snapshot = await scenario.driverService.getBootstrapState();
  assert.equal(
    snapshot.vehicles.find((vehicle) => vehicle.id === 'admin-vehicle-01')
      ?.operationalStatus,
    'repair',
  );
  assert.equal(
    (await scenario.adminVehiclesService.getVehicle('admin-vehicle-01')).status,
    'maintenance',
  );
  const history = await scenario.ordersService.listOrderHistory(assigned.id);
  assert.equal(history[0]?.actor.role, 'driver');
  assert.match(history[0]?.summary ?? '', /несправність борта: Двигун/);
});

test('urgent breakdown on a logist-only demo board does not abort the shared scenario', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  const before = await scenario.ordersService.getOrder('mock-order-1248');
  const account = scenario.authService.listDemoAccounts().find(
    (candidate) => candidate.userId === 'logist-demo-driver-06',
  );
  assert.ok(account);

  const assigned = await scenario.ordersService.assignVehicle(before.id, {
    activeVehicleShift: {
      driver: { id: account.userId, name: account.fullName },
      id: 'shift-logist-demo-06',
      startedAt: new Date(Date.now() - 30 * 60_000).toISOString(),
    },
    assignedVehicle: {
      boardNumber: 'Борт 06',
      id: 'logist-demo-vehicle-06',
      model: 'VIP',
      plateNumber: 'AA 6606 КХ',
    },
    estimatedEndAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
    expectedVersion: before.version,
    idempotencyKey: 'scenario-demo-board-breakdown-assignment',
  });
  await scenario.authService.login({ device, login: account.login, password: account.password });
  const trip = (await scenario.driverService.getBootstrapState()).trips.find(
    (candidate) => candidate.orderId === assigned.id,
  );
  assert.ok(trip);

  await scenario.driverService.reportUrgentTripVehicleProblem(trip.id, 'wheel');

  const returned = await scenario.ordersService.getOrder(assigned.id);
  const snapshot = await scenario.driverService.getBootstrapState();
  assert.equal(returned.status, 'waiting_logist');
  assert.equal(returned.attentionReasons?.[0]?.code, 'resource_unavailable');
  assert.equal(
    snapshot.vehicles.find((vehicle) => vehicle.id === 'logist-demo-vehicle-06')
      ?.operationalStatus,
    'repair',
  );
});

test('urgent refusal exposes operational reasons and still requires a comment for other', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  const before = await scenario.ordersService.getOrder('mock-order-1248');
  const account = scenario.authService.listDemoAccounts().find(
    (candidate) => candidate.userId === 'logist-demo-driver-05',
  );
  assert.ok(account);

  const assigned = await scenario.ordersService.assignVehicle(before.id, {
    activeVehicleShift: {
      driver: { id: account.userId, name: account.fullName },
      id: 'shift-logist-demo-05',
      startedAt: new Date(Date.now() - 30 * 60_000).toISOString(),
    },
    assignedVehicle: {
      boardNumber: 'Борт 05', id: 'logist-demo-vehicle-05', model: 'VIP', plateNumber: 'AA 5505 КХ',
    },
    estimatedEndAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
    expectedVersion: before.version,
    idempotencyKey: 'scenario-conditions-rejection-assignment',
  });
  await scenario.authService.login({ device, login: account.login, password: account.password });
  const trip = (await scenario.driverService.getBootstrapState()).trips.find(
    (candidate) => candidate.orderId === assigned.id,
  );
  assert.ok(trip);

  await scenario.driverService.rejectUrgentTrip(trip.id, 'order_conditions_mismatch');
  const returned = await scenario.ordersService.getOrder(assigned.id);
  assert.equal(
    returned.attentionReasons?.[0]?.summary,
    'Водій відмовився: Умови замовлення не підходять',
  );

  const nextScenario = createMockScenario(new MemorySessionStorage());
  const nextOrder = await nextScenario.ordersService.getOrder('mock-order-1248');
  const nextAccount = nextScenario.authService.listDemoAccounts().find(
    (candidate) => candidate.userId === 'logist-demo-driver-05',
  );
  assert.ok(nextAccount);
  const nextAssigned = await nextScenario.ordersService.assignVehicle(nextOrder.id, {
    activeVehicleShift: {
      driver: { id: nextAccount.userId, name: nextAccount.fullName },
      id: 'shift-logist-demo-05',
      startedAt: new Date(Date.now() - 30 * 60_000).toISOString(),
    },
    assignedVehicle: {
      boardNumber: 'Борт 05', id: 'logist-demo-vehicle-05', model: 'VIP', plateNumber: 'AA 5505 КХ',
    },
    estimatedEndAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
    expectedVersion: nextOrder.version,
    idempotencyKey: 'scenario-other-rejection-assignment',
  });
  await nextScenario.authService.login({ device, login: nextAccount.login, password: nextAccount.password });
  const nextTrip = (await nextScenario.driverService.getBootstrapState()).trips.find(
    (candidate) => candidate.orderId === nextAssigned.id,
  );
  assert.ok(nextTrip);
  await assert.rejects(
    () => nextScenario.driverService.rejectUrgentTrip(nextTrip.id, 'other'),
    /короткий коментар/,
  );
});

test('shared mock scenario controls expose the same urgent acceptance and refusal flow as the driver', async () => {
  const makeAssignmentInput = (order) => ({
    activeVehicleShift: {
      driver: { id: 'logist-demo-driver-06', name: 'Олег Ткаченко' },
      id: 'shift-logist-demo-06',
      startedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    },
    assignedVehicle: {
      boardNumber: 'Борт 06',
      id: 'logist-demo-vehicle-06',
      model: 'VIP',
      plateNumber: 'AA 6606 КХ',
    },
    estimatedEndAt: new Date(Date.now() + 90 * 60_000).toISOString(),
    expectedVersion: order.version,
    idempotencyKey: `urgent-demo-${order.id}-${order.version}`,
  });

  const acceptedScenario = createMockScenario(new MemorySessionStorage());
  const acceptedBefore = await acceptedScenario.ordersService.getOrder('mock-order-1248');
  const acceptedPending = await acceptedScenario.ordersService.assignVehicle(
    acceptedBefore.id,
    makeAssignmentInput(acceptedBefore),
  );
  const accepted = await acceptedScenario.mockScenario.confirmUrgentAssignment(
    acceptedPending.id,
    'Олег Ткаченко',
  );
  assert.equal(accepted.assignment?.status, 'confirmed');
  assert.equal(accepted.status, 'assigned');
  assert.equal(accepted.version, acceptedPending.version + 1);
  await acceptedScenario.authService.login({
    device,
    login: driverAccount.login,
    password: driverAccount.password,
  });
  assert.ok((await acceptedScenario.driverService.getBootstrapState()).trips.some(
    (trip) => trip.orderId === accepted.id && trip.status === 'assigned',
  ));

  const rejectedScenario = createMockScenario(new MemorySessionStorage());
  const rejectedBefore = await rejectedScenario.ordersService.getOrder('mock-order-1248');
  const rejectedPending = await rejectedScenario.ordersService.assignVehicle(
    rejectedBefore.id,
    makeAssignmentInput(rejectedBefore),
  );
  const rejected = await rejectedScenario.mockScenario.rejectUrgentAssignment(
    rejectedPending.id,
    'cannot_arrive_on_time',
    null,
    'Олег Ткаченко',
    'logist-demo-driver-06',
  );
  assert.equal(rejected.status, 'waiting_logist');
  assert.equal(rejected.assignedVehicle, null);
  assert.equal(rejected.attentionReasons?.filter((reason) => reason.resolvedAt === null).length, 1);
  assert.equal(rejected.attentionReasons?.at(-1)?.code, 'driver_rejected');
  assert.equal(rejected.attentionReasons?.at(-1)?.details?.driverRejectionReason, 'cannot_arrive_on_time');
  assert.equal(rejected.attentionReasons?.at(-1)?.details?.driverId, 'logist-demo-driver-06');
  assert.equal(rejected.attentionReasons?.at(-1)?.details?.driverName, 'Олег Ткаченко');
  assert.equal(rejected.attentionReasons?.at(-1)?.details?.vehicleBoardNumber, 'Борт 06');
  assert.equal(rejected.attentionReasons?.at(-1)?.details?.vehicleModel, 'VIP');
  assert.equal(rejected.attentionReasons?.at(-1)?.details?.vehiclePlateNumber, 'AA 6606 КХ');
});

test('shared mock scenario reset restores orders, fleet trips and driver credentials together', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  const before = await scenario.ordersService.getOrder('mock-order-1248');
  await scenario.ordersService.assignVehicle(before.id, {
    activeVehicleShift: {
      driver: { id: 'logist-demo-driver-04', name: 'Сергій Коваленко' },
      id: 'shift-logist-demo-04',
      startedAt: new Date(Date.now() - 3 * 60 * 60_000).toISOString(),
    },
    assignedVehicle: { boardNumber: 'Борт 04', id: 'logist-demo-vehicle-04', model: 'VIP', plateNumber: 'AA 4404 КХ' },
    estimatedEndAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
    expectedVersion: before.version,
    idempotencyKey: 'scenario-reset-assignment',
  });

  await scenario.authService.resetDemoScenario();
  const resetOrder = await scenario.ordersService.getOrder(before.id);
  assert.equal(resetOrder.status, 'waiting_logist');
  assert.equal(resetOrder.assignedVehicle, null);
  assert.ok(
    scenario.authService.listDemoAccounts().some(
      (account) => account.userId === 'logist-demo-driver-04',
    ),
  );
});

test('shared mock scenario uses its injected clock for the ten-second urgent timeout', async () => {
  let now = Date.parse('2026-08-06T08:00:00.000Z');
  let scheduled = null;
  const scenario = createMockScenario(new MemorySessionStorage(), {
    clock: {
      now: () => now,
      setTimeout: (callback) => {
        scheduled = callback;
        return callback;
      },
      clearTimeout: (timer) => {
        if (timer === scheduled) scheduled = null;
      },
    },
  });
  const before = await scenario.ordersService.getOrder('mock-order-1248');
  const assigned = await scenario.ordersService.assignVehicle(before.id, {
    activeVehicleShift: {
      driver: { id: 'logist-demo-driver-06', name: 'Олег Ткаченко' },
      id: 'shift-logist-demo-06',
      startedAt: new Date(now - 5 * 60_000).toISOString(),
    },
    assignedVehicle: { boardNumber: 'Борт 06', id: 'logist-demo-vehicle-06', model: 'VIP', plateNumber: 'AA 6606 КХ' },
    estimatedEndAt: new Date(now + 90 * 60_000).toISOString(),
    expectedVersion: before.version,
    idempotencyKey: 'scenario-fake-clock-assignment',
  });
  assert.equal(
    assigned.assignment?.confirmationExpiresAt,
    new Date(now + 10_000).toISOString(),
  );
  assert.ok(scheduled);

  now += 10_000;
  scheduled();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const timedOut = await scenario.ordersService.getOrder(before.id);
  assert.equal(timedOut.status, 'waiting_logist');
  assert.equal(timedOut.assignment?.status, 'timed_out');
  assert.equal(timedOut.attentionReasons?.[0]?.code, 'driver_confirmation_timeout');
  assert.equal(timedOut.attentionReasons?.[0]?.details?.confirmationWindowSeconds, 10);
  assert.equal(timedOut.attentionReasons?.[0]?.details?.driverName, 'Олег Ткаченко');
  assert.equal(timedOut.attentionReasons?.[0]?.details?.vehicleBoardNumber, 'Борт 06');
  assert.equal(timedOut.attentionReasons?.[0]?.details?.vehicleModel, 'VIP');
});
