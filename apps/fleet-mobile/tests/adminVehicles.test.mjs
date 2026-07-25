import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError } from '@project-fleet/api-client';

import {
  MockAdminVehiclesService,
  adminVehicleFixtures,
  filterAdminVehicles,
} from '../src/features/admin/adminVehiclesModel.ts';

const VEHICLE_1 = 'admin-vehicle-01';
const ACTIVE_VEHICLE = 'admin-vehicle-03';
const INACTIVE_VEHICLE = 'admin-vehicle-05';

const createService = (options = {}) =>
  new MockAdminVehiclesService({
    delayMs: 0,
    idFactory: (sequence) => `created-vehicle-${sequence}`,
    now: () => '2026-07-25T12:00:00.000Z',
    ...options,
  });

const expectApiError = async (operation, code) => {
  await assert.rejects(operation, (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, code);
    return true;
  });
};

test('vehicle fixtures use the supported statuses and preserve their basic invariants', () => {
  const statuses = new Set(['available', 'in_use', 'maintenance', 'inactive']);

  assert.equal(adminVehicleFixtures.length, 10);
  for (const vehicle of adminVehicleFixtures) {
    assert.equal(statuses.has(vehicle.status), true);
    assert.equal(Number.isInteger(vehicle.version) && vehicle.version > 0, true);
    if (!vehicle.isActive) {
      assert.equal(vehicle.status, 'inactive');
    }
    if (vehicle.activeShift) {
      assert.equal(vehicle.status, 'in_use');
    }
    if (vehicle.status === 'available' || vehicle.status === 'maintenance') {
      assert.equal(vehicle.activeShift, null);
    }
  }
});

test('list returns defensive copies, has a stable name sort and never mutates fixtures', async () => {
  const fixtureSnapshot = structuredClone(adminVehicleFixtures);
  const service = createService();
  const first = await service.listVehicles();
  first.items[0].name = 'Змінена назва';
  first.items[0].assignedDriver = { id: 'changed', fullName: 'Changed' };
  const second = await service.listVehicles();

  assert.equal(second.items.some((vehicle) => vehicle.name === 'Змінена назва'), false);
  assert.deepEqual(adminVehicleFixtures, fixtureSnapshot);
  assert.deepEqual(
    second.items.map((vehicle) => vehicle.id),
    [...second.items]
      .sort((left, right) => left.name.localeCompare(right.name, 'uk-UA'))
      .map((vehicle) => vehicle.id),
  );
});

test('list filters by name, registration number, assigned driver, case and whitespace', async () => {
  const service = createService();

  assert.deepEqual(
    (await service.listVehicles({ query: '  сервісний   БОРТ ' })).items.map(
      (vehicle) => vehicle.id,
    ),
    ['admin-vehicle-04'],
  );
  assert.deepEqual(
    (await service.listVehicles({ query: 'aa 1006 pf' })).items.map(
      (vehicle) => vehicle.id,
    ),
    ['admin-vehicle-06'],
  );
  assert.deepEqual(
    (await service.listVehicles({ query: '  тестовий   водій  3 ' })).items.map(
      (vehicle) => vehicle.id,
    ),
    ['admin-vehicle-03'],
  );
});

test('list supports every status and combines query with status', async () => {
  const service = createService();
  const expectedByStatus = {
    available: ['admin-vehicle-01', 'admin-vehicle-02', 'admin-vehicle-07', 'admin-vehicle-10'],
    in_use: ['admin-vehicle-03', 'admin-vehicle-06'],
    maintenance: ['admin-vehicle-04', 'admin-vehicle-08'],
    inactive: ['admin-vehicle-05', 'admin-vehicle-09'],
  };

  for (const [status, expected] of Object.entries(expectedByStatus)) {
    const result = await service.listVehicles({ status });
    assert.deepEqual(result.items.map((vehicle) => vehicle.id).sort(), expected.sort());
  }

  assert.deepEqual(
    (
      await service.listVehicles({
        query: 'тестовий водій',
        status: 'in_use',
      })
    ).items.map((vehicle) => vehicle.id),
    ['admin-vehicle-03', 'admin-vehicle-06'],
  );
});

test('get returns a defensive copy and unknown vehicle has a typed error', async () => {
  const service = createService();
  const vehicle = await service.getVehicle(VEHICLE_1);
  vehicle.registrationNumber = 'ZZ 9999 ZZ';

  assert.equal((await service.getVehicle(VEHICLE_1)).registrationNumber, 'AA 1001 PF');
  await expectApiError(() => service.getVehicle('unknown-vehicle'), 'VEHICLE_NOT_FOUND');
});

test('create validates input and returns the agreed default vehicle state', async () => {
  const service = createService();
  const created = await service.createVehicle(
    { name: '  Новий   борт ', registrationNumber: ' aa 1234 pf ' },
    { idempotencyKey: 'create-vehicle-1' },
  );

  assert.deepEqual(created, {
    activeShift: null,
    assignedDriver: null,
    createdAt: '2026-07-25T12:00:00.000Z',
    id: 'created-vehicle-11',
    isActive: true,
    name: 'Новий борт',
    registrationNumber: 'AA 1234 PF',
    status: 'available',
    updatedAt: '2026-07-25T12:00:00.000Z',
    version: 1,
  });

  await expectApiError(
    () =>
      service.createVehicle(
        { name: '   ', registrationNumber: 'AA 2222 PF' },
        { idempotencyKey: 'create-empty-name' },
      ),
    'VALIDATION_ERROR',
  );
  await expectApiError(
    () =>
      service.createVehicle(
        { name: 'Борт', registrationNumber: '   ' },
        { idempotencyKey: 'create-empty-registration' },
      ),
    'VALIDATION_ERROR',
  );
});

test('create rejects duplicate registrations and makes idempotent replays safe', async () => {
  const service = createService();
  const input = { name: 'Борт для повтору', registrationNumber: 'AA 1337 PF' };
  const first = await service.createVehicle(input, { idempotencyKey: 'create-replay' });
  const replay = await service.createVehicle(input, { idempotencyKey: 'create-replay' });

  assert.deepEqual(replay, first);
  assert.equal((await service.listVehicles()).items.filter((vehicle) => vehicle.registrationNumber === 'AA 1337 PF').length, 1);
  await expectApiError(
    () =>
      service.createVehicle(
        { name: 'Дублікат', registrationNumber: 'aa 1337 pf' },
        { idempotencyKey: 'create-duplicate' },
      ),
    'VEHICLE_REGISTRATION_NUMBER_ALREADY_EXISTS',
  );
  await expectApiError(
    () =>
      service.createVehicle(
        { name: 'Інший payload', registrationNumber: 'AA 1444 PF' },
        { idempotencyKey: 'create-replay' },
      ),
    'VALIDATION_ERROR',
  );
});

test('update changes only submitted fields and returns a new version', async () => {
  const service = createService();
  const before = await service.getVehicle(VEHICLE_1);
  const updated = await service.updateVehicle(
    VEHICLE_1,
    { expectedVersion: before.version, name: 'Оновлений борт' },
    { idempotencyKey: 'update-name' },
  );

  assert.equal(updated.name, 'Оновлений борт');
  assert.equal(updated.registrationNumber, before.registrationNumber);
  assert.equal(updated.version, before.version + 1);
  assert.equal(updated.updatedAt, '2026-07-25T12:00:00.000Z');

  const updatedRegistration = await service.updateVehicle(
    VEHICLE_1,
    { expectedVersion: updated.version, registrationNumber: 'AA 2222 PF' },
    { idempotencyKey: 'update-registration' },
  );
  assert.equal(updatedRegistration.registrationNumber, 'AA 2222 PF');
  assert.equal(updatedRegistration.name, 'Оновлений борт');
});

test('update detects version conflicts, duplicate registration and preserves the vehicle after errors', async () => {
  const service = createService();
  const before = await service.getVehicle(VEHICLE_1);

  await assert.rejects(
    () =>
      service.updateVehicle(
        VEHICLE_1,
        { expectedVersion: before.version + 1, name: 'Не застосувати' },
        { idempotencyKey: 'update-stale' },
      ),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, 'VERSION_CONFLICT');
      assert.deepEqual(error.details, { currentVersion: before.version });
      return true;
    },
  );
  await expectApiError(
    () =>
      service.updateVehicle(
        VEHICLE_1,
        { expectedVersion: before.version, registrationNumber: 'AA 1002 PF' },
        { idempotencyKey: 'update-duplicate' },
      ),
    'VEHICLE_REGISTRATION_NUMBER_ALREADY_EXISTS',
  );
  assert.deepEqual(await service.getVehicle(VEHICLE_1), before);
});

test('status updates retain vehicle invariants', async () => {
  const service = createService();
  const maintenance = await service.getVehicle('admin-vehicle-04');
  const available = await service.updateVehicle(
    maintenance.id,
    { expectedVersion: maintenance.version, status: 'available' },
    { idempotencyKey: 'update-maintenance-to-available' },
  );
  assert.equal(available.status, 'available');

  const active = await service.getVehicle(ACTIVE_VEHICLE);
  await expectApiError(
    () =>
      service.updateVehicle(
        active.id,
        { expectedVersion: active.version, status: 'available' },
        { idempotencyKey: 'update-active-available' },
      ),
    'VEHICLE_HAS_ACTIVE_SHIFT',
  );
  await expectApiError(
    () =>
      service.updateVehicle(
        VEHICLE_1,
        { expectedVersion: 3, status: 'in_use' },
        { idempotencyKey: 'update-no-shift-in-use' },
      ),
    'VALIDATION_ERROR',
  );
});

test('deactivate changes availability and activation restores an available vehicle with a new version', async () => {
  const service = createService();
  const before = await service.getVehicle(VEHICLE_1);
  const deactivated = await service.deactivateVehicle(
    before.id,
    { expectedVersion: before.version },
    { idempotencyKey: 'deactivate-vehicle' },
  );

  assert.equal(deactivated.isActive, false);
  assert.equal(deactivated.status, 'inactive');
  assert.equal(deactivated.version, before.version + 1);

  const activated = await service.activateVehicle(
    before.id,
    { expectedVersion: deactivated.version },
    { idempotencyKey: 'activate-vehicle' },
  );
  assert.equal(activated.isActive, true);
  assert.equal(activated.status, 'available');
  assert.equal(activated.version, deactivated.version + 1);
});

test('deactivate and activate reject stale versions and active shifts', async () => {
  const service = createService();
  const inactive = await service.getVehicle(INACTIVE_VEHICLE);

  await expectApiError(
    () =>
      service.deactivateVehicle(
        ACTIVE_VEHICLE,
        { expectedVersion: 7 },
        { idempotencyKey: 'deactivate-active-shift' },
      ),
    'VEHICLE_HAS_ACTIVE_SHIFT',
  );
  await expectApiError(
    () =>
      service.activateVehicle(
        inactive.id,
        { expectedVersion: inactive.version + 1 },
        { idempotencyKey: 'activate-stale' },
      ),
    'VERSION_CONFLICT',
  );
});

test('all vehicle mutations replay the original result for an identical idempotency key', async () => {
  const service = createService();
  const before = await service.getVehicle(VEHICLE_1);
  const updateInput = { expectedVersion: before.version, name: 'Борт з replay' };
  const updateOptions = { idempotencyKey: 'update-replay' };
  const updated = await service.updateVehicle(VEHICLE_1, updateInput, updateOptions);
  assert.deepEqual(
    await service.updateVehicle(VEHICLE_1, updateInput, updateOptions),
    updated,
  );

  const deactivateInput = { expectedVersion: updated.version };
  const deactivateOptions = { idempotencyKey: 'deactivate-replay' };
  const deactivated = await service.deactivateVehicle(
    VEHICLE_1,
    deactivateInput,
    deactivateOptions,
  );
  assert.deepEqual(
    await service.deactivateVehicle(
      VEHICLE_1,
      deactivateInput,
      deactivateOptions,
    ),
    deactivated,
  );

  const activateInput = { expectedVersion: deactivated.version };
  const activateOptions = { idempotencyKey: 'activate-replay' };
  const activated = await service.activateVehicle(
    VEHICLE_1,
    activateInput,
    activateOptions,
  );
  assert.deepEqual(
    await service.activateVehicle(VEHICLE_1, activateInput, activateOptions),
    activated,
  );
});

test('reset restores fixtures and clears idempotency state', async () => {
  const service = createService();
  await service.createVehicle(
    { name: 'Тимчасовий борт', registrationNumber: 'AA 1555 PF' },
    { idempotencyKey: 'reset-create-key' },
  );
  assert.equal((await service.listVehicles()).items.length, 11);

  service.reset();
  assert.equal((await service.listVehicles()).items.length, adminVehicleFixtures.length);
  const recreated = await service.createVehicle(
    { name: 'Після скидання', registrationNumber: 'AA 1666 PF' },
    { idempotencyKey: 'reset-create-key' },
  );
  assert.equal(recreated.name, 'Після скидання');
});

test('pure filtering returns a new array and accepts an all status', () => {
  const result = filterAdminVehicles(adminVehicleFixtures, { status: 'all' });
  assert.notEqual(result, adminVehicleFixtures);
  assert.equal(result.length, adminVehicleFixtures.length);
});
