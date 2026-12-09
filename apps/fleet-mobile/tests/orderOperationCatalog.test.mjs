import assert from 'node:assert/strict';
import test from 'node:test';
import { orderOperationLabels, orderOperationOptions } from '@project-fleet/shared';
import { MockOrdersService } from '../src/services/orders/mockOrdersService.ts';
import { createMockScenario } from '../src/services/mock/createMockScenario.ts';
import { MemorySessionStorage } from '../src/services/storage/memorySessionStorage.ts';

const names = ['Доставка товару', 'Перевезення до моргу', 'Забір з дому на кремацію',
  'Забір з моргу на кремацію', 'Забір з дому на кладовище', 'Забір з моргу на кладовище'];
const inputFor = (code) => ({ operationType: code, priority: 'planned', serviceClass: 'standard',
  customerName: 'QA Operation Types', customerPhone: '+380671234567', pickupAddress: 'QA Pickup',
  destinationAddress: 'QA Destination', deceasedWeightKg: 85, clientPriceMinor: 100000,
  dispatcherComment: 'QA mock only', scheduledAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
  idempotencyKey: `qa-operation-${code}` });

test('mock directory contains exactly the six customer-approved choices in order and returns isolated copies', async () => {
  const service = new MockOrdersService();
  const options = await service.listOperationTypes();
  assert.deepEqual(options.map(({ name }) => name), names);
  assert.equal(new Set(options.map(({ code }) => code)).size, 6);
  options[0].name = 'Changed by caller';
  assert.deepEqual((await service.listOperationTypes()).map(({ name }) => name), names);
  for (const { code, name } of orderOperationOptions) assert.equal(orderOperationLabels[code], name);
  assert.equal(orderOperationLabels.home_carry_out, 'Винос з дому');
  assert.equal(orderOperationLabels.cremation_transit, 'Транзит на кремацію');
});

for (const { code, name } of orderOperationOptions) {
  test(`mock preserves ${code} across create, edit, history and driver projection`, async () => {
    const scenario = createMockScenario(new MemorySessionStorage());
    const input = inputFor(code);
    const created = await scenario.ordersService.createOrder(input);
    assert.equal((await scenario.ordersService.getOrder(created.id)).operationType, code);
    const changedCode = orderOperationOptions.find((option) => option.code !== code).code;
    const changed = await scenario.ordersService.updateOrder(created.id, { ...input,
      operationType: changedCode, expectedVersion: created.version });
    const history = await scenario.ordersService.listOrderHistory(created.id);
    assert.ok(history.some((entry) => entry.changes.some((change) =>
      change.field === 'operationType' && change.before === code && change.after === changedCode)));
    const restored = await scenario.ordersService.updateOrder(created.id, { ...input, expectedVersion: changed.version });
    const fleet = await scenario.fleetService.getSnapshot();
    const shift = fleet.shifts.find((shift) => shift.status === 'active');
    assert.ok(shift);
    const vehicle = fleet.vehicles.find((vehicle) => vehicle.id === shift.vehicleId);
    const account = scenario.authService.listDemoAccounts().find((account) => account.userId === shift.driverId);
    assert.ok(account);
    await scenario.ordersService.assignVehicle(created.id, {
      activeVehicleShift: { id: shift.id, startedAt: shift.startedAt, driver: { id: account.userId, name: account.fullName } },
      assignedVehicle: { id: vehicle.id, model: vehicle.model, boardNumber: vehicle.boardNumber, plateNumber: vehicle.plateNumber },
      estimatedEndAt: new Date(Date.parse(input.scheduledAt) + 3600_000).toISOString(),
      expectedVersion: restored.version, idempotencyKey: `qa-assignment-${code}`,
    });
    await scenario.authService.login({ login: account.login, password: account.password,
      device: { installationId: 'qa-operation-types', platform: 'ios', appVersion: 'test', buildNumber: 'test' } });
    const trip = (await scenario.driverService.getBootstrapState()).trips.find((trip) => trip.orderId === created.id);
    assert.ok(trip);
    assert.equal(trip.operationName, name);
  });
}
