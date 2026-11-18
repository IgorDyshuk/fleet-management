import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import test from 'node:test';

import { MockAdminUsersService, canUseAdminUsersCapability } from '../src/features/admin/adminUsersModel.ts';
import { HttpAdminUsersService } from '../src/services/admin/httpAdminUsersService.ts';
import { MockAuthService, mockDemoAccounts } from '../src/services/auth/mockAuthService.ts';
import { createMockScenario } from '../src/services/mock/createMockScenario.ts';
import { createSharedMockScenarioClient } from '../src/services/mock/sharedMockClient.ts';
import { ApiError } from '@project-fleet/api-client';
import { MockResourceOrderHistoryService } from '../src/services/resources/resourceOrderHistoryService.ts';
import { MemorySessionStorage } from '../src/services/storage/memorySessionStorage.ts';

const device = { installationId: 'deletion-test', platform: 'ios', appVersion: '1', buildNumber: '1' };
const accountFor = (role) => mockDemoAccounts.find((account) => account.role === role);
const signIn = (auth, role) => {
  const { login, password } = accountFor(role);
  return auth.login({ login, password, device });
};
const input = (user, key = `delete-${user.id}`) => ({ expectedVersion: user.version, idempotencyKey: key });
const createWorker = (service, role = 'driver') => service.createUser({
  email: 'worker@example.test', fullName: 'Тестовий Працівник', phone: '+380671234567', role,
});
const rejectsCode = (operation, code) => assert.rejects(operation, (error) => error.code === code);

for (const role of ['driver', 'logist', 'dispatcher']) {
  test(`admin permanently deletes a ${role}, retaining history and allowing phone reuse with a new ID`, async () => {
    const scenario = createMockScenario(new MemorySessionStorage());
    await signIn(scenario.authService, 'admin');
    const { user } = await createWorker(scenario.adminUsersService, role);
    const orders = await scenario.ordersService.listOrders();
    const histories = await Promise.all(orders.map((order) => scenario.ordersService.listOrderHistory(order.id)));
    const before = scenario.fleetService.getCurrentSnapshot();
    const result = await scenario.adminUsersService.deleteUser(user.id, input(user));
    assert.equal(result.userId, user.id);
    const [audit] = scenario.adminUsersService.getDeletionAudit();
    assert.equal(audit.fullName, user.fullName);
    assert.equal(audit.deletedBy, 'user-admin-1');
    assert.equal('phone' in audit, false);
    assert.equal('email' in audit, false);
    assert.equal('avatarUrl' in audit, false);
    assert.equal((await scenario.adminOverviewService.getOverview()).recentEvents[0].title, 'Видалено працівника');
    assert.ok(Number.isFinite(Date.parse(result.deletedAt)));
    assert.equal(await scenario.adminUsersService.getUserById(user.id), null);
    assert.equal((await scenario.adminUsersService.listUsers()).some((item) => item.id === user.id), false);
    assert.equal((await scenario.adminUsersService.listLogistDrivers()).some((item) => item.id === user.id), false);
    assert.equal(scenario.authService.listDemoAccounts().some((item) => item.userId === user.id), false);
    const after = scenario.fleetService.getCurrentSnapshot();
    assert.equal(after.users.some((item) => item.id === user.id), false);
    assert.deepEqual(after.shifts, before.shifts);
    assert.deepEqual(after.trips, before.trips);
    assert.deepEqual(await scenario.ordersService.listOrders(), orders);
    assert.deepEqual(await Promise.all(orders.map((order) => scenario.ordersService.listOrderHistory(order.id))), histories);
    await rejectsCode(() => scenario.adminUsersService.activateUser(user.id), 'USER_NOT_FOUND');
    await rejectsCode(() => scenario.adminUsersService.resetPassword(user.id), 'USER_NOT_FOUND');
    await rejectsCode(() => scenario.adminUsersService.listUserSessions(user.id), 'USER_NOT_FOUND');
    const recreated = await createWorker(scenario.adminUsersService, role);
    assert.notEqual(recreated.user.id, user.id);
    assert.deepEqual(recreated.user.activeShift, null);
  });
}

test('deletion requires admin and excludes self and other administrators', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  const user = await scenario.adminUsersService.getUserById('admin-worker-driver-2');
  await rejectsCode(() => scenario.adminUsersService.deleteUser(user.id, input(user)), 'FORBIDDEN_ROLE');
  for (const role of ['logist', 'dispatcher', 'driver']) {
    await signIn(scenario.authService, role);
    await rejectsCode(() => scenario.adminUsersService.deleteUser(user.id, input(user)), 'FORBIDDEN_ROLE');
  }
  await signIn(scenario.authService, 'admin');
  for (const id of ['user-admin-1', 'user-admin-first-login']) {
    await rejectsCode(() => scenario.adminUsersService.deleteUser(id, { expectedVersion: 1, idempotencyKey: id }), 'FORBIDDEN_ROLE');
  }
  assert.ok(await scenario.adminUsersService.getUserById(user.id));
});

test('active shifts and vehicle assignments block deletion without side effects', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  await signIn(scenario.authService, 'admin');
  const user = await scenario.adminUsersService.getUserById('admin-worker-driver-1');
  const before = scenario.fleetService.getCurrentSnapshot();
  await assert.rejects(() => scenario.adminUsersService.deleteUser(user.id, input(user)), (error) => {
    assert.equal(error.code, 'USER_DELETION_BLOCKED');
    assert.match(error.message, /активна зміна/);
    assert.match(error.message, /закріплений автомобіль/);
    assert.match(error.message, /незавершені/);
    return true;
  });
  assert.deepEqual(scenario.fleetService.getCurrentSnapshot(), before);
  assert.deepEqual(await scenario.adminUsersService.getUserById(user.id), user);
  const idle = await scenario.adminUsersService.getUserById('admin-worker-driver-2');
  await scenario.adminVehiclesService.assignDriver('admin-vehicle-03', {
    expectedVersion: 1, assignedDriver: { id: idle.id, fullName: idle.fullName },
  }, { idempotencyKey: 'assign-idle' });
  await assert.rejects(() => scenario.adminUsersService.deleteUser(idle.id, input(idle)), /закріплений автомобіль/);
});

test('unfinished order projection blocks deletion even without an active fleet shift', async () => {
  const seed = createMockScenario(new MemorySessionStorage());
  const orders = await seed.ordersService.listOrders();
  const order = orders.find((item) => item.status !== 'completed' && item.status !== 'cancelled');
  const scenario = createMockScenario(new MemorySessionStorage(), { orders: [{
    ...order, activeVehicleShift: { id: 'stale-shift', startedAt: '2026-11-15T08:00:00Z', driver: { id: 'admin-worker-driver-2', name: 'Павло Бойко' } },
  }] });
  await signIn(scenario.authService, 'admin');
  const user = await scenario.adminUsersService.getUserById('admin-worker-driver-2');
  await assert.rejects(() => scenario.adminUsersService.deleteUser(user.id, input(user)), /незавершені/);
});

test('deletion checks versions and replays only the same successful command', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  await signIn(scenario.authService, 'admin');
  const { user } = await createWorker(scenario.adminUsersService);
  const staleInput = input(user);
  await scenario.adminUsersService.updateUserData(user.id, {
    email: user.email, fullName: 'Нове Ім’я', phone: user.phone, expectedVersion: user.version,
  });
  await rejectsCode(() => scenario.adminUsersService.deleteUser(user.id, staleInput), 'VERSION_CONFLICT');
  const current = await scenario.adminUsersService.getUserById(user.id);
  const command = input(current);
  const results = await Promise.all([
    scenario.adminUsersService.deleteUser(user.id, command),
    scenario.adminUsersService.deleteUser(user.id, command),
  ]);
  assert.deepEqual(results[0], results[1]);
  assert.deepEqual(await scenario.adminUsersService.deleteUser(user.id, command), results[0]);
  await rejectsCode(() => scenario.adminUsersService.deleteUser(user.id, { ...command, idempotencyKey: 'different' }), 'USER_NOT_FOUND');
  await rejectsCode(() => scenario.adminUsersService.deleteUser('another-user', command), 'IDEMPOTENCY_KEY_REUSED');
});

test('invalid deletion commands fail and a stale vehicle selection cannot resurrect a user', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  await signIn(scenario.authService, 'admin');
  const { user } = await createWorker(scenario.adminUsersService);
  for (const command of [null, {}, { expectedVersion: 1, idempotencyKey: '' }, { expectedVersion: 0, idempotencyKey: 'key' }, { expectedVersion: 1, idempotencyKey: 42 }]) {
    await rejectsCode(() => scenario.adminUsersService.deleteUser(user.id, command), 'VALIDATION_ERROR');
  }
  await scenario.adminUsersService.deleteUser(user.id, input(user));
  await rejectsCode(() => scenario.adminVehiclesService.assignDriver('admin-vehicle-03', {
    expectedVersion: 1, assignedDriver: { id: user.id, fullName: user.fullName },
  }, { idempotencyKey: 'stale-selection' }), 'USER_DELETED');
  assert.equal((await scenario.adminVehiclesService.getVehicle('admin-vehicle-03')).assignedDriver, null);
});

test('deletion invalidates first-login challenges and stored sessions, including refresh', async () => {
  const storage = new MemorySessionStorage();
  const scenario = createMockScenario(storage, { getActorUserId: () => 'user-admin-1' });
  const created = await createWorker(scenario.adminUsersService);
  await scenario.authService.login({ login: '+380671234567', password: created.temporaryPassword, device });
  await scenario.adminUsersService.deleteUser(created.user.id, input(created.user));
  await rejectsCode(() => scenario.authService.completeFirstLogin({ newPassword: 'Personal2026!' }), 'USER_DELETED');
  assert.equal(await storage.load(), null);
  const second = await createWorker(scenario.adminUsersService);
  await scenario.authService.login({ login: '+380671234567', password: second.temporaryPassword, device });
  await scenario.authService.completeFirstLogin({ newPassword: 'Personal2026!' });
  const stored = await storage.load();
  await scenario.adminUsersService.deleteUser(second.user.id, input(second.user));
  await rejectsCode(() => scenario.authService.refresh(), 'USER_DELETED');
  assert.equal(await storage.load(), null);
  await storage.save(stored);
  await rejectsCode(() => scenario.authService.restoreSession(), 'USER_DELETED');
  assert.equal(await storage.load(), null);
  await rejectsCode(() => scenario.authService.login({ login: '+380671234567', password: 'Personal2026!', device }), 'INVALID_CREDENTIALS');
});

test('deletion capability is enabled only in the admin HTTP scope', () => {
  const requests = [];
  for (const scope of ['admin', 'logist']) {
    const service = new HttpAdminUsersService({ request: (request) => requests.push(request) }, null, { scope });
    assert.equal(canUseAdminUsersCapability(service, 'deletion'), scope === 'admin');
    assert.equal(typeof service.deleteUser, 'function');
  }
  assert.equal(canUseAdminUsersCapability({}, 'deletion'), false);
  assert.equal(canUseAdminUsersCapability(new MockAdminUsersService(), 'deletion'), false);
  assert.deepEqual(requests, []);
});

test('reset restores seed accounts but does not reuse IDs for created workers', async () => {
  const scenario = createMockScenario(new MemorySessionStorage());
  await signIn(scenario.authService, 'admin');
  const { user } = await createWorker(scenario.adminUsersService);
  await scenario.adminUsersService.deleteUser(user.id, input(user));
  await scenario.authService.resetDemoScenario();
  const next = await createWorker(scenario.adminUsersService);
  assert.notEqual(next.user.id, user.id);
  assert.ok(await scenario.adminUsersService.getUserById('admin-worker-driver-2'));
});

test('historical completion identity and financial plan remain readable after deletion and phone reuse', async () => {
  const seed = createMockScenario(new MemorySessionStorage());
  const template = (await seed.ordersService.listOrders())[0];
  const completed = {
    ...template, status: 'completed', activeVehicleShift: null,
    financialPlan: { companyRemainderMinor: 125000, plannedExecutorPaymentMinor: 45000, recordedAt: '2026-11-14T12:00:00Z', recordedBy: { id: 'user-logist-1', name: 'Олена Марченко', role: 'logist' } },
    completion: {
      completedAt: '2026-11-14T12:00:00Z', shiftId: 'historical-shift',
      driver: { id: 'admin-worker-driver-2', name: 'Павло Бойко (на момент рейсу)' },
      vehicle: { id: 'historical-board', boardNumber: '1', model: 'Mercedes', plateNumber: 'AA 1234 AA' },
    },
  };
  const scenario = createMockScenario(new MemorySessionStorage(), { orders: [completed] });
  await signIn(scenario.authService, 'admin');
  let user = await scenario.adminUsersService.getUserById('admin-worker-driver-2');
  const phone = user.phone;
  const historyService = new MockResourceOrderHistoryService(scenario.ordersService);
  const before = await historyService.listCompletedOrdersPageForDriver(user.id, { limit: 20 });
  user = await scenario.adminUsersService.deactivateUser(user.id);
  await scenario.adminUsersService.deleteUser(user.id, input(user));
  await scenario.adminUsersService.createUser({ fullName: 'Інший Працівник', phone, email: null, role: 'driver' });
  assert.deepEqual(await historyService.listCompletedOrdersPageForDriver(user.id, { limit: 20 }), before);
  assert.equal(before.items[0].driver.name, completed.completion.driver.name);
  assert.deepEqual((await scenario.ordersService.getOrder(completed.id)).financialPlan, completed.financialPlan);
});

test('failed access checks preserve the session on network errors', async () => {
  const storage = new MemorySessionStorage();
  const auth = new MockAuthService(storage);
  await signIn(auth, 'driver');
  const saved = await storage.load();
  auth.setAccessGuard(async () => { throw new ApiError({ kind: 'network', code: 'OFFLINE', message: 'Offline' }); });
  await rejectsCode(() => auth.checkAccess(), 'OFFLINE');
  assert.deepEqual(await storage.load(), saved);
  assert.equal(auth.getAuthenticatedUserId(), 'user-driver-1');
});

test('a stale deleted-user access response cannot clear another signed-in account', async () => {
  const storage = new MemorySessionStorage();
  const auth = new MockAuthService(storage);
  await signIn(auth, 'driver');
  let rejectAccess;
  auth.setAccessGuard((id) => id === 'user-driver-1'
    ? new Promise((_resolve, reject) => { rejectAccess = reject; }) : Promise.resolve());
  const check = auth.checkAccess();
  await signIn(auth, 'admin');
  const adminSession = await storage.load();
  rejectAccess(new ApiError({ kind: 'unauthorized', code: 'USER_DELETED', message: 'Deleted', status: 401 }));
  await rejectsCode(() => check, 'USER_DELETED');
  assert.equal(auth.getAuthenticatedUserId(), 'user-admin-1');
  assert.deepEqual(await storage.load(), adminSession);
});

// Real HTTP RPC test: independent auth stores and clients, one common server.
test('shared server deletion signs out two devices and rejects stale RPC work', { timeout: 20000 }, async (t) => {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const server = spawn(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--experimental-strip-types', 'scripts/shared-mock-server.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, SHARED_MOCK_HOST: '127.0.0.1', SHARED_MOCK_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => server.kill('SIGTERM'));
  await new Promise((resolve, reject) => {
    server.stdout.on('data', () => resolve());
    server.stderr.on('data', (data) => reject(new Error(String(data))));
    server.once('error', reject);
    server.once('exit', (code) => reject(new Error(`Server exited: ${code}`)));
  });
  const makeClient = (getActorUserId) => createSharedMockScenarioClient({ baseUrl: `http://127.0.0.1:${port}`, getActorUserId, timeoutMs: 2000 });
  const admin = makeClient(() => 'user-admin-1');
  const workerDevices = [1, 2].map(() => {
    const storage = new MemorySessionStorage();
    const auth = new MockAuthService(storage);
    const client = makeClient(() => auth.getAuthenticatedUserId());
    auth.setAccessGuard((id) => client.assertUserAccess(id));
    return { auth, client, storage };
  });
  for (const { auth } of workerDevices) await signIn(auth, 'driver');
  const driverId = 'admin-worker-driver-1';
  let driver = await admin.adminUsersService.getUserById(driverId);
  await rejectsCode(() => workerDevices[0].client.adminUsersService.deleteUser(driverId, input(driver)), 'FORBIDDEN_ROLE');
  await rejectsCode(() => admin.adminUsersService.deleteUser(driverId, input(driver)), 'USER_DELETION_BLOCKED');
  await workerDevices[0].client.driverService.reportBreakdown('shift-driver-42', 'engine');
  const board = await admin.adminVehiclesService.getVehicle('admin-vehicle-01');
  await admin.adminVehiclesService.assignDriver(board.id, { expectedVersion: board.version, assignedDriver: null }, { idempotencyKey: 'clear-board' });
  driver = await admin.adminUsersService.getUserById(driverId);
  const orders = await admin.ordersService.listOrders();
  const history = await admin.adminVehiclesService.listVehicleShiftHistory(board.id);
  assert.ok(history.some((shift) => shift.driver?.fullName === driver.fullName));
  const deleted = await admin.adminUsersService.deleteUser(driverId, input(driver, 'shared-delete'));
  assert.deepEqual(await admin.adminUsersService.deleteUser(driverId, input(driver, 'shared-delete')), deleted);
  assert.equal(await admin.adminUsersService.getUserById(driverId), null);
  for (const { auth, client, storage } of workerDevices) {
    await rejectsCode(() => client.ordersService.listOrders(), 'USER_DELETED');
    await rejectsCode(() => client.driverService.startShift('admin-vehicle-03'), 'USER_DELETED');
    await rejectsCode(() => auth.checkAccess(), 'USER_DELETED');
    assert.equal(await storage.load(), null);
    await rejectsCode(() => auth.login({ ...accountFor('driver'), device }), 'INVALID_CREDENTIALS');
  }
  assert.deepEqual(await admin.ordersService.listOrders(), orders);
  assert.deepEqual(await admin.adminVehiclesService.listVehicleShiftHistory(board.id), history);
  const stale = makeClient(() => 'user-driver-1');
  await rejectsCode(() => stale.ordersService.listOrders(), 'USER_DELETED');
});
