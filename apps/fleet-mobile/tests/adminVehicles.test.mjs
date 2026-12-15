import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { ApiError } from '@project-fleet/api-client';

import {
  MockAdminVehiclesService,
  adminVehicleFixtures,
  filterAdminVehicles,
  formatVehicleRegistrationNumberInput,
  isValidVehicleRegistrationNumber,
} from '../src/features/admin/adminVehiclesModel.ts';
import {
  formatBreakdownDescription,
  formatStoredBreakdownDescription,
} from '../src/features/fleet/breakdownReasons.ts';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(testDirectory, '../../..');
const readRepositoryFile = (path) => readFile(join(repositoryRoot, path), 'utf8');

const VEHICLE_1 = 'admin-vehicle-03';
const ACTIVE_VEHICLE = 'admin-vehicle-01';
const INACTIVE_VEHICLE = 'test-inactive-vehicle';

const testInactiveVehicle = {
  ...adminVehicleFixtures[2],
  id: INACTIVE_VEHICLE,
  isActive: false,
  registrationNumber: 'AA 9900 ТЕ',
  status: 'inactive',
  version: 1,
};

const testMaintenanceVehicle = {
  ...adminVehicleFixtures[2],
  id: 'test-maintenance-vehicle',
  registrationNumber: 'AA 9911 ТЕ',
  status: 'maintenance',
  version: 1,
};

const createStateService = (options = {}) =>
  createService({
    maintenanceHistory: {
      [testMaintenanceVehicle.id]: [
        {
          completedAt: null,
          description: 'Діагностика обладнання.',
          id: 'test-maintenance-history-1',
          startedAt: '2026-07-26T08:00:00.000+03:00',
          status: 'open',
        },
      ],
    },
    vehicles: [...adminVehicleFixtures, testMaintenanceVehicle, testInactiveVehicle],
    ...options,
  });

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

test('vehicle fixtures use supported service classes, statuses and preserve their basic invariants', () => {
  const statuses = new Set(['available', 'in_use', 'maintenance', 'inactive']);
  const serviceClasses = new Set(['standard', 'vip']);

  assert.equal(adminVehicleFixtures.length, 3);
  for (const vehicle of adminVehicleFixtures) {
    assert.equal(statuses.has(vehicle.status), true);
    assert.equal(serviceClasses.has(vehicle.serviceClass), true);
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

  const vipVehicles = adminVehicleFixtures.filter(
    (vehicle) => vehicle.serviceClass === 'vip',
  );
  assert.equal(vipVehicles.length, 1);
  assert.equal(vipVehicles[0].name, 'Cadillac Escalade');
});

test('breakdown reason formatter removes duplicated predefined labels safely', () => {
  assert.equal(formatBreakdownDescription('engine'), 'Двигун');
  assert.equal(formatBreakdownDescription('engine', 'Двигун'), 'Двигун');
  assert.equal(formatBreakdownDescription('engine', 'Двигатель'), 'Двигун');
  assert.equal(formatBreakdownDescription('engine', 'Сторонній шум'), 'Двигун: Сторонній шум');

  assert.equal(formatBreakdownDescription('accident'), 'ДТП');
  assert.equal(formatBreakdownDescription('accident', 'ДТП'), 'ДТП');
  assert.equal(
    formatBreakdownDescription('accident', 'Пошкоджено передню частину'),
    'ДТП: Пошкоджено передню частину',
  );

  assert.equal(formatBreakdownDescription('wheel', 'Колесо'), 'Колесо');
  assert.equal(
    formatBreakdownDescription('electrical', 'Електрообладнання'),
    'Електрообладнання',
  );
  assert.equal(
    formatBreakdownDescription('other', 'Не працює коробка передач'),
    'Інша причина: Не працює коробка передач',
  );
});

test('stored maintenance descriptions are normalized without destructive migration', () => {
  assert.equal(formatStoredBreakdownDescription('Двигатель: Двигун'), 'Двигун');
  assert.equal(formatStoredBreakdownDescription('Двигун: Двигун'), 'Двигун');
  assert.equal(formatStoredBreakdownDescription('ДТП: ДТП'), 'ДТП');
  assert.equal(formatStoredBreakdownDescription('Колесо: Колесо'), 'Колесо');
  assert.equal(
    formatStoredBreakdownDescription('Двигун: Сторонній шум'),
    'Двигун: Сторонній шум',
  );
  assert.equal(
    formatStoredBreakdownDescription('Інша причина: Не працює коробка передач'),
    'Інша причина: Не працює коробка передач',
  );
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
    (await service.listVehicles({ query: '  cadillac ' })).items.map(
      (vehicle) => vehicle.id,
    ),
    ['admin-vehicle-02'],
  );
  assert.deepEqual(
    (await service.listVehicles({ query: 'aa 1020 вк' })).items.map(
      (vehicle) => vehicle.id,
    ),
    ['admin-vehicle-01'],
  );
  assert.deepEqual(
    (await service.listVehicles({ query: '  катерина   мельник  ' })).items.map(
      (vehicle) => vehicle.id,
    ),
    ['admin-vehicle-02'],
  );
});

test('list supports every status and combines query with status', async () => {
  const service = createStateService();
  const expectedByStatus = {
    available: ['admin-vehicle-02', 'admin-vehicle-03'],
    in_use: ['admin-vehicle-01'],
    maintenance: ['test-maintenance-vehicle'],
    inactive: ['test-inactive-vehicle'],
  };

  for (const [status, expected] of Object.entries(expectedByStatus)) {
    const result = await service.listVehicles({ status });
    assert.deepEqual(result.items.map((vehicle) => vehicle.id).sort(), expected.sort());
  }

  assert.deepEqual(
    (
      await service.listVehicles({
        query: 'олег петренко',
        status: 'in_use',
      })
    ).items.map((vehicle) => vehicle.id),
    ['admin-vehicle-01'],
  );
});

test('mock vehicle list starts with mixed statuses for visual review', async () => {
  const service = createService();
  const result = await service.listVehicles();

  assert.deepEqual(result.items.map((vehicle) => vehicle.status).sort(), [
    'available',
    'available',
    'in_use',
  ]);
});

test('get returns a defensive copy and unknown vehicle has a typed error', async () => {
  const service = createService();
  const vehicle = await service.getVehicle(VEHICLE_1);
  vehicle.registrationNumber = 'ZZ 9999 ZZ';

  assert.equal((await service.getVehicle(VEHICLE_1)).registrationNumber, 'AA 5566 ОС');
  await expectApiError(() => service.getVehicle('unknown-vehicle'), 'VEHICLE_NOT_FOUND');
});

test('shift and maintenance histories are copied, newest first and hidden for unknown vehicles', async () => {
  const service = createStateService();
  const shifts = await service.listVehicleShiftHistory(ACTIVE_VEHICLE);
  const maintenance = await service.listVehicleMaintenanceHistory(
    testMaintenanceVehicle.id,
  );
  shifts[0].driver.fullName = 'Змінене ім’я';
  maintenance[0].description = 'Змінений запис';

  assert.deepEqual(
    (await service.listVehicleShiftHistory(ACTIVE_VEHICLE)).map((item) => item.id),
    ['shift-driver-42'],
  );
  assert.deepEqual(
    (await service.listVehicleMaintenanceHistory(testMaintenanceVehicle.id)).map(
      (item) => item.id,
    ),
    ['test-maintenance-history-1'],
  );
  await expectApiError(
    () => service.listVehicleShiftHistory('unknown-vehicle'),
    'VEHICLE_NOT_FOUND',
  );
  await expectApiError(
    () => service.listVehicleMaintenanceHistory('unknown-vehicle'),
    'VEHICLE_NOT_FOUND',
  );
});

test('create validates input and returns the agreed default vehicle state', async () => {
  const service = createService();
  const created = await service.createVehicle(
    {
      serviceClass: 'vip',
      name: '  Новий   борт ',
      registrationNumber: ' aa 1234 pf ',
    },
    { idempotencyKey: 'create-vehicle-1' },
  );

  assert.deepEqual(created, {
    activeShift: null,
    assignedDriver: null,
    serviceClass: 'vip',
    createdAt: '2026-07-25T12:00:00.000Z',
    id: 'created-vehicle-4',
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
        { serviceClass: 'standard', name: '   ', registrationNumber: 'AA 2222 PF' },
        { idempotencyKey: 'create-empty-name' },
      ),
    'VALIDATION_ERROR',
  );
  await expectApiError(
    () =>
      service.createVehicle(
        { serviceClass: 'standard', name: 'Борт', registrationNumber: '   ' },
        { idempotencyKey: 'create-empty-registration' },
      ),
    'VALIDATION_ERROR',
  );
  await expectApiError(
    () =>
      service.createVehicle(
        {
          serviceClass: 'oversized',
          name: 'Борт',
          registrationNumber: 'AA 2223 PF',
        },
        { idempotencyKey: 'create-invalid-serviceClass' },
      ),
    'VALIDATION_ERROR',
  );
});

test('Ukrainian registration input formats plate groups while typing', () => {
  assert.equal(formatVehicleRegistrationNumberInput('a'), 'A');
  assert.equal(formatVehicleRegistrationNumberInput('aa1'), 'AA1');
  assert.equal(formatVehicleRegistrationNumberInput('aa1234pf'), 'AA 1234 PF');
  assert.equal(formatVehicleRegistrationNumberInput('аа-1234-тe9'), 'АА-1234-ТE9');
  assert.equal(isValidVehicleRegistrationNumber('AA 1234 PF'), true);
  assert.equal(isValidVehicleRegistrationNumber('AA 123 PF'), false);
  assert.equal(formatVehicleRegistrationNumberInput('345-77kk'), '345-77KK');
  assert.equal(formatVehicleRegistrationNumberInput('VIP-IRYNA'), 'VIP-IRYNA');
  assert.equal(isValidVehicleRegistrationNumber('345-77KK'), true);
  assert.equal(isValidVehicleRegistrationNumber('VIP-IRYNA'), true);
  assert.equal(isValidVehicleRegistrationNumber('AA 12PF'), false);
});

test('service class is explicit and never inferred from the vehicle name', async () => {
  const service = createService();
  const standardCadillac = await service.createVehicle(
    {
      serviceClass: 'standard',
      name: 'Cadillac Escalade',
      registrationNumber: 'AA 2468 PF',
    },
    { idempotencyKey: 'create-standard-cadillac' },
  );
  const vipVehicle = await service.createVehicle(
    {
      serviceClass: 'vip',
      name: 'Борт для особливого обслуговування',
      registrationNumber: 'AA 2469 PF',
    },
    { idempotencyKey: 'create-vip-not-cadillac' },
  );

  assert.equal(standardCadillac.serviceClass, 'standard');
  assert.equal(standardCadillac.status, 'available');
  assert.equal(standardCadillac.activeShift, null);
  assert.equal(vipVehicle.serviceClass, 'vip');
  assert.equal(vipVehicle.status, 'available');
  assert.equal(vipVehicle.activeShift, null);
});

test('create rejects duplicate registrations and makes idempotent replays safe', async () => {
  const service = createService();
  const input = {
    serviceClass: 'standard',
    name: 'Борт для повтору',
    registrationNumber: 'AA 1337 PF',
  };
  const first = await service.createVehicle(input, { idempotencyKey: 'create-replay' });
  const replay = await service.createVehicle(input, { idempotencyKey: 'create-replay' });

  assert.deepEqual(replay, first);
  assert.equal((await service.listVehicles()).items.filter((vehicle) => vehicle.registrationNumber === 'AA 1337 PF').length, 1);
  await expectApiError(
    () =>
      service.createVehicle(
        {
          serviceClass: 'standard',
          name: 'Дублікат',
          registrationNumber: 'aa 1337 pf',
        },
        { idempotencyKey: 'create-duplicate' },
      ),
    'VEHICLE_REGISTRATION_NUMBER_ALREADY_EXISTS',
  );
  await expectApiError(
    () =>
      service.createVehicle(
        {
          serviceClass: 'standard',
          name: 'Інший payload',
          registrationNumber: 'AA 1444 PF',
        },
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
    {
      serviceClass: 'vip',
      expectedVersion: updated.version,
      registrationNumber: 'AA 2222 PF',
    },
    { idempotencyKey: 'update-registration' },
  );
  assert.equal(updatedRegistration.registrationNumber, 'AA 2222 PF');
  assert.equal(updatedRegistration.name, 'Оновлений борт');
  assert.equal(updatedRegistration.serviceClass, 'vip');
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
        { expectedVersion: before.version, registrationNumber: 'AA 3344 МР' },
        { idempotencyKey: 'update-duplicate' },
      ),
    'VEHICLE_REGISTRATION_NUMBER_ALREADY_EXISTS',
  );
  assert.deepEqual(await service.getVehicle(VEHICLE_1), before);
});

test('maintenance completion retains vehicle invariants', async () => {
  const service = createStateService();
  const maintenance = await service.getVehicle(testMaintenanceVehicle.id);
  const restored = await service.completeMaintenance(
    maintenance.id,
    { expectedVersion: maintenance.version },
    { idempotencyKey: 'complete-maintenance-to-available' },
  );
  assert.equal(restored.status, 'available');
  assert.equal(restored.version, maintenance.version + 1);
  const completedRepair = await service.listVehicleMaintenanceHistory(
    maintenance.id,
  );
  assert.equal(completedRepair[0].status, 'completed');
  assert.ok(completedRepair[0].completedAt);

  const active = await service.getVehicle(ACTIVE_VEHICLE);
  await expectApiError(
    () =>
      service.completeMaintenance(
        active.id,
        { expectedVersion: active.version },
        { idempotencyKey: 'complete-active-vehicle' },
      ),
    'VEHICLE_HAS_ACTIVE_SHIFT',
  );
  await expectApiError(
    async () => {
      const available = await service.getVehicle(VEHICLE_1);
      return service.completeMaintenance(
        VEHICLE_1,
        { expectedVersion: available.version },
        { idempotencyKey: 'complete-vehicle-not-in-maintenance' },
      );
    },
    'VALIDATION_ERROR',
  );
});

test('maintenance command atomically stores the fault reason and changes status once', async () => {
  const service = createService();
  const available = await service.getVehicle('admin-vehicle-02');
  const input = {
    comment: '  Потрібна діагностика   підвіски ',
    expectedVersion: available.version,
    reason: 'wheel',
  };
  const options = { idempotencyKey: 'start-maintenance-wheel' };

  const maintenance = await service.startMaintenance(
    available.id,
    input,
    options,
  );

  assert.equal(maintenance.status, 'maintenance');
  assert.equal(maintenance.isActive, true);
  assert.equal(maintenance.activeShift, null);
  assert.deepEqual(maintenance.assignedDriver, available.assignedDriver);
  assert.equal(maintenance.version, available.version + 1);
  assert.equal(
    (await service.listVehicles({ status: 'available' })).items.some(
      (vehicle) => vehicle.id === available.id,
    ),
    false,
  );
  assert.equal(
    (await service.listVehicles({ status: 'maintenance' })).items.some(
      (vehicle) => vehicle.id === available.id,
    ),
    true,
  );

  const history = await service.listVehicleMaintenanceHistory(available.id);
  assert.equal(history.length, 1);
  assert.equal(history[0].status, 'open');
  assert.equal(history[0].completedAt, null);
  assert.equal(history[0].description, 'Колесо: Потрібна діагностика підвіски');

  const replay = await service.startMaintenance(
    available.id,
    input,
    options,
  );
  assert.deepEqual(replay, maintenance);
  assert.equal((await service.listVehicleMaintenanceHistory(available.id)).length, 1);

  const availableAgain = await service.completeMaintenance(
    available.id,
    { expectedVersion: maintenance.version },
    { idempotencyKey: 'complete-maintenance-to-available' },
  );
  assert.equal(availableAgain.status, 'available');
  assert.equal(availableAgain.version, maintenance.version + 1);
  const completedHistory = await service.listVehicleMaintenanceHistory(available.id);
  assert.equal(completedHistory[0].status, 'completed');
  assert.ok(completedHistory[0].completedAt);

  await expectApiError(
    () =>
      service.completeMaintenance(
        available.id,
        { expectedVersion: availableAgain.version },
        { idempotencyKey: 'complete-maintenance-twice' },
      ),
    'VALIDATION_ERROR',
  );
});

test('maintenance command validates the reason and preserves Vehicle invariants', async () => {
  const service = createStateService();
  const before = await service.getVehicle(VEHICLE_1);

  await expectApiError(
    () =>
      service.startMaintenance(
        before.id,
        { expectedVersion: before.version, reason: 'other', comment: '   ' },
        { idempotencyKey: 'maintenance-other-empty' },
      ),
    'VALIDATION_ERROR',
  );
  assert.deepEqual(await service.getVehicle(before.id), before);
  assert.deepEqual(await service.listVehicleMaintenanceHistory(before.id), []);

  const active = await service.getVehicle(ACTIVE_VEHICLE);
  await expectApiError(
    () =>
      service.startMaintenance(
        active.id,
        { expectedVersion: active.version, reason: 'engine' },
        { idempotencyKey: 'maintenance-active-shift' },
      ),
    'VEHICLE_HAS_ACTIVE_SHIFT',
  );

  const inactive = await service.getVehicle(INACTIVE_VEHICLE);
  await expectApiError(
    () =>
      service.startMaintenance(
        inactive.id,
        { expectedVersion: inactive.version, reason: 'engine' },
        { idempotencyKey: 'maintenance-inactive' },
      ),
    'VEHICLE_INACTIVE',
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
  assert.deepEqual(
    (await service.listVehicleLifecycleHistory(VEHICLE_1)).map((item) => ({
      description: item.description,
      type: item.type,
    })),
    [
      { description: 'Борт повернуто в роботу', type: 'activated' },
      { description: 'Борт деактивовано', type: 'deactivated' },
    ],
  );
});

test('deactivate and activate reject stale versions and active shifts', async () => {
  const service = createStateService();
  const inactive = await service.getVehicle(INACTIVE_VEHICLE);
  const active = await service.getVehicle(ACTIVE_VEHICLE);

  await expectApiError(
    () =>
      service.deactivateVehicle(
        ACTIVE_VEHICLE,
        { expectedVersion: active.version },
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

test('admin can assign or remove a driver directly on an active vehicle without an active shift', async () => {
  const service = createStateService();
  const before = await service.getVehicle(VEHICLE_1);
  const assigned = await service.assignDriver(
    before.id,
    {
      assignedDriver: { id: 'new-driver', fullName: '  Новий   водій ' },
      expectedVersion: before.version,
    },
    { idempotencyKey: 'assign-driver' },
  );

  assert.deepEqual(assigned.assignedDriver, {
    id: 'new-driver',
    fullName: 'Новий водій',
  });
  assert.equal(assigned.activeShift, null);
  const unassigned = await service.assignDriver(
    before.id,
    { assignedDriver: null, expectedVersion: assigned.version },
    { idempotencyKey: 'unassign-driver' },
  );
  assert.equal(unassigned.assignedDriver, null);

  const active = await service.getVehicle(ACTIVE_VEHICLE);
  await expectApiError(
    () =>
      service.assignDriver(
        active.id,
        {
          assignedDriver: { id: 'other-driver', fullName: 'Інший водій' },
          expectedVersion: active.version,
        },
        { idempotencyKey: 'assign-active-shift' },
      ),
    'VEHICLE_HAS_ACTIVE_SHIFT',
  );
  const inactive = await service.getVehicle(INACTIVE_VEHICLE);
  await expectApiError(
    () =>
      service.assignDriver(
        inactive.id,
        {
          assignedDriver: { id: 'other-driver', fullName: 'Інший водій' },
          expectedVersion: inactive.version,
        },
        { idempotencyKey: 'assign-inactive' },
      ),
    'VEHICLE_INACTIVE',
  );

  const inactiveUnassigned = await service.assignDriver(
    inactive.id,
    { assignedDriver: null, expectedVersion: inactive.version },
    { idempotencyKey: 'unassign-inactive' },
  );
  assert.equal(inactiveUnassigned.assignedDriver, null);
});

test('delete is a permanent action after vehicle deactivation', async () => {
  const service = createStateService();
  const activeVehicle = await service.getVehicle(VEHICLE_1);
  await expectApiError(
    () =>
      service.deleteVehicle(
        activeVehicle.id,
        { expectedVersion: activeVehicle.version },
        { idempotencyKey: 'delete-active' },
      ),
    'VEHICLE_MUST_BE_INACTIVE_TO_DELETE',
  );

  const assignedVehicle = await service.getVehicle('admin-vehicle-02');
  const deactivatedAssigned = await service.deactivateVehicle(
    assignedVehicle.id,
    { expectedVersion: assignedVehicle.version },
    { idempotencyKey: 'deactivate-assigned' },
  );
  assert.deepEqual(
    await service.deleteVehicle(
      assignedVehicle.id,
      { expectedVersion: deactivatedAssigned.version },
      { idempotencyKey: 'delete-assigned' },
    ),
    { deleted: true, vehicleId: assignedVehicle.id },
  );

  const historyVehicle = await service.getVehicle(testMaintenanceVehicle.id);
  const inactiveHistoryVehicle = await service.deactivateVehicle(
    historyVehicle.id,
    { expectedVersion: historyVehicle.version },
    { idempotencyKey: 'deactivate-history-vehicle' },
  );
  assert.deepEqual(
    await service.deleteVehicle(
      historyVehicle.id,
      { expectedVersion: inactiveHistoryVehicle.version },
      { idempotencyKey: 'delete-history-vehicle' },
    ),
    { deleted: true, vehicleId: historyVehicle.id },
  );

  const inactive = await service.getVehicle(INACTIVE_VEHICLE);
  const deleted = await service.deleteVehicle(
    inactive.id,
    { expectedVersion: inactive.version },
    { idempotencyKey: 'delete-inactive' },
  );
  assert.deepEqual(deleted, { deleted: true, vehicleId: INACTIVE_VEHICLE });
  assert.equal(
    (await service.listVehicles()).items.some((vehicle) => vehicle.id === INACTIVE_VEHICLE),
    false,
  );
  assert.deepEqual(
    await service.deleteVehicle(
      inactive.id,
      { expectedVersion: inactive.version },
      { idempotencyKey: 'delete-inactive' },
    ),
    deleted,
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
    {
      serviceClass: 'standard',
      name: 'Тимчасовий борт',
      registrationNumber: 'AA 1555 PF',
    },
    { idempotencyKey: 'reset-create-key' },
  );
  assert.equal((await service.listVehicles()).items.length, 4);

  service.reset();
  assert.equal((await service.listVehicles()).items.length, adminVehicleFixtures.length);
  const recreated = await service.createVehicle(
    {
      serviceClass: 'vip',
      name: 'Після скидання',
      registrationNumber: 'AA 1666 PF',
    },
    { idempotencyKey: 'reset-create-key' },
  );
  assert.equal(recreated.name, 'Після скидання');
});

test('pure filtering returns a new array and accepts an all status', () => {
  const result = filterAdminVehicles(adminVehicleFixtures, { status: 'all' });
  assert.notEqual(result, adminVehicleFixtures);
  assert.equal(result.length, adminVehicleFixtures.length);
});

test('admin vehicles screen is service-driven and replaces the vehicles placeholder', async () => {
  const [screen, resourceHook, resourceCard, adminScreen, composition] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminVehiclesScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/logist/useLogistResources.ts'),
    readRepositoryFile('apps/fleet-mobile/src/features/logist/LogistVehicleResourceCard.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/services/composition/createAppServices.ts'),
  ]);

  assert.ok(adminScreen.includes('import { AdminVehiclesScreen }'));
  assert.ok(adminScreen.includes('adminVehiclesService'));
  assert.ok(adminScreen.includes('<AdminVehiclesScreen'));
  assert.ok(adminScreen.includes("const [vehicleQuery, setVehicleQuery] = useState('')"));
  assert.ok(adminScreen.includes('onQueryChange={setVehicleQuery}'));
  assert.ok(adminScreen.includes('query={vehicleQuery}'));
  assert.equal(
    adminScreen.includes('subtitle="Автомобілі, зміни та технічний стан"'),
    false,
  );
  assert.ok(composition.includes('const scenario = createMockScenario(sessionStorage)'));
  assert.ok(composition.includes('adminVehiclesService: scenario.adminVehiclesService'));
  assert.ok(screen.includes('service: AdminVehiclesService'));
  assert.ok(screen.includes('onQueryChange(query: string): void'));
  assert.ok(screen.includes('query: string'));
  assert.ok(screen.includes('useLogistResources(reloadKey)'));
  assert.ok(screen.includes('getLogistResourceSections(filteredItems)'));
  assert.ok(screen.includes('<LogistVehicleResourceCard'));
  assert.ok(screen.includes('reloadKey'));
  assert.ok(resourceHook.includes('useOrders()'));
  assert.ok(resourceHook.includes('createLogistVehicleResourceItemsFromAdminVehicles'));
  assert.ok(resourceCard.includes('item.upcomingOrders'));
  assert.ok(resourceCard.includes('{item.freeWindow}'));
  assert.ok(resourceCard.includes('Поточне замовлення'));
  assert.equal(screen.includes('adminVehicleFixtures'), false);
});

test('admin vehicles screen exposes search, approved filters and logist resource sections', async () => {
  const screen = await readRepositoryFile(
    'apps/fleet-mobile/src/features/admin/AdminVehiclesScreen.tsx',
  );

  for (const label of ['Усі', 'Вільні', 'У зміні', 'Ремонт', 'Неактивні']) {
    assert.ok(screen.includes(`label: '${label}'`));
  }
  for (const status of ['all', 'available', 'in_use', 'maintenance', 'inactive']) {
    assert.ok(screen.includes(`value: '${status}'`));
  }
  assert.equal(screen.includes('На рейсі'), false);
  assert.equal(screen.includes('on_trip'), false);
  assert.equal(screen.includes('on_shift'), false);
  assert.ok(screen.includes("useState<VehicleFilter>('all')"));
  assert.ok(screen.includes('<FilterScrollView'));
  assert.ok(screen.includes('horizontal'));
  assert.ok(screen.includes('contentContainerStyle={styles.filtersContent}'));
  assert.ok(screen.includes('accessibilityRole="tablist"'));
  assert.ok(screen.includes('accessibilityLabel="Пошук бортів"'));
  assert.ok(screen.includes('Борти'));
  assert.ok(screen.includes('Пошук за назвою, номером або водієм'));
  assert.ok(screen.includes('accessibilityLabel="Очистити пошук бортів"'));
  assert.ok(screen.includes('<RefreshControl'));
  assert.ok(screen.includes('refreshing={resources.isRefreshing}'));
  assert.ok(screen.includes("free: 'Вільні'"));
  assert.ok(screen.includes("working: 'Виконують замовлення'"));
  assert.ok(screen.includes("broken: 'Несправні'"));
  assert.ok(screen.includes("selectedFilter === 'all'"));
  assert.ok(screen.includes('<SectionList'));
  assert.ok(screen.includes('sections={'));
  assert.ok(screen.includes('{sectionTitles[section.key]} ({section.data.length})'));
  assert.ok(screen.includes("marginTop: 18,\n    marginBottom: 9,"));
  assert.ok(screen.includes('filteredSectionSpacer: { height: 18 }'));
  assert.ok(screen.includes('virtualizedVehicleCard: { marginBottom: 11 }'));
  assert.equal(screen.includes('scrollToLocation'), false);
});

test('admin vehicle card renders approved DTO fields, labels and non-interactive default', async () => {
  const [card, model] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminVehicleCard.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/adminVehiclesModel.ts'),
  ]);

  for (const field of [
    'vehicle.registrationNumber',
    'vehicle.name',
    'vehicle.serviceClass',
    'vehicle.status',
    'vehicle.assignedDriver',
    'vehicle.activeShift',
  ]) {
    assert.ok(card.includes(field));
  }
  assert.ok(card.includes("standard: 'Стандартний'"));
  assert.ok(card.includes("vip: 'VIP'"));
  assert.ok(model.includes("export type VehicleServiceClass = 'standard' | 'vip'"));
  assert.ok(model.includes('serviceClass: VehicleServiceClass'));
  assert.equal(model.includes('VehicleCapacity'), false);
  assert.equal(model.includes('capacity:'), false);
  assert.ok(card.includes("available: 'Вільний'"));
  assert.ok(card.includes("in_use: 'У зміні'"));
  assert.ok(card.includes("maintenance: 'Ремонт'"));
  assert.ok(card.includes("inactive: 'Неактивний'"));
  assert.ok(card.includes("return '—';"));
  assert.ok(card.includes('if (!isInteractive)'));
  assert.ok(card.includes('accessibilityRole="button"'));
  assert.ok(card.includes('Борт перебуває на ремонті'));
  assert.ok(card.includes('{vehicle.name}'));
  assert.ok(card.includes("ios: 'chevron.right'"));
  assert.ok(card.includes("android: 'chevron_right'"));
  assert.ok(card.includes('styles.statusBadge'));
  assert.ok(card.includes('styles.repairBlock'));
  assert.ok(card.includes('{getVehicleServiceClassLabel(vehicle.serviceClass)}'));
  assert.equal(card.includes('{vehicle.name} · {getVehicleServiceClassLabel(vehicle.serviceClass)}'), false);
  assert.ok(card.includes('Водій'));
  assert.ok(card.includes('Активна зміна'));
  assert.ok(card.includes('getVehicleActiveShiftLabel(vehicle)'));
  assert.ok(card.includes('styles.statusDot'));
  assert.equal(card.includes("status === 'on_trip'"), false);
  assert.equal(card.includes("status === 'on_shift'"), false);
  assert.equal(card.includes("status === 'vip'"), false);
});

test('admin vehicles screen opens the administrator account and keeps its state handling', async () => {
  const [screen, adminScreen] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminVehiclesScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminScreen.tsx'),
  ]);

  assert.ok(screen.includes('accessibilityLabel="Відкрити акаунт адміністратора"'));
  assert.ok(screen.includes('onOpenAccount'));
  assert.ok(adminScreen.includes('onOpenAccount={openAdminAccount}'));
  assert.ok(screen.includes('Завантажуємо борти'));
  assert.ok(screen.includes('Не вдалося завантажити борти'));
  assert.ok(screen.includes('Бортів поки немає'));
  assert.ok(screen.includes('Додані автомобілі з’являться тут.'));
  assert.ok(screen.includes('Немає бортів із таким статусом'));
  assert.ok(screen.includes('Нічого не знайдено'));
  assert.ok(screen.includes('Очистити пошук'));
  assert.equal(screen.includes('AdminSettingsModal'), false);
  assert.equal(screen.includes('MobileWorkspaceTabBar'), false);
});

test('admin vehicles list exposes a real create entry point in the existing vehicle workspace', async () => {
  const [screen, adminScreen, createScreen] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminVehiclesScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminCreateVehicleScreen.tsx'),
  ]);

  assert.ok(screen.includes('onAddVehicle(): void'));
  assert.ok(screen.includes('accessibilityLabel="Додати борт"'));
  assert.ok(screen.includes("ios: 'plus'"));
  assert.ok(screen.includes('onPress={onAddVehicle}'));
  assert.ok(adminScreen.includes('import { AdminCreateVehicleScreen }'));
  assert.ok(adminScreen.includes('const [isVehicleCreateOpen, setIsVehicleCreateOpen]'));
  assert.ok(adminScreen.includes('const openAdminVehicleCreate = useCallback'));
  assert.ok(adminScreen.includes('onAddVehicle={openAdminVehicleCreate}'));
  assert.ok(adminScreen.includes('<AdminCreateVehicleScreen'));
  assert.ok(adminScreen.includes('const vehiclePageDepth = isVehicleEditOpen'));
  assert.ok(adminScreen.includes('isVehicleCreateOpen || isVehicleDetailOpen'));
  assert.ok(adminScreen.includes('vehicleDetailTransitionProgress.value = withTiming('));
  assert.ok(createScreen.includes('AdminCreateVehicleHeader'));
  assert.ok(createScreen.includes('accessibilityLabel="Повернутися до списку бортів"'));
});

test('admin vehicle create screen contains only the approved vehicle form fields', async () => {
  const [screen, hook] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminCreateVehicleScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/useAdminCreateVehicle.ts'),
  ]);

  for (const text of [
    'Додати борт',
    'Назва борта',
    'Державний номер',
    'Стандартний',
    'VIP',
  ]) {
    assert.ok(`${screen}\n${hook}`.includes(text), text);
  }

  for (const forbidden of [
    'Марка',
    'Модель',
    'VIN',
    'Пробіг',
    'Паливо',
    'assignedDriver',
    'activeShift',
    'status selector',
    'maintenance',
    'photos',
  ]) {
    assert.equal(screen.includes(forbidden), false, forbidden);
  }

  assert.ok(hook.includes("serviceClass: 'standard'"));
  assert.ok(hook.includes("{ label: 'Стандартний', value: 'standard' }"));
  assert.ok(hook.includes("{ label: 'VIP', value: 'vip' }"));
  assert.ok(screen.includes('accessibilityRole="radio"'));
  assert.ok(screen.includes('accessibilityState={{ selected: isSelected }}'));
});

test('admin vehicle create validation trims fields and maps duplicate registration to the number field', async () => {
  const [screen, hook] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminCreateVehicleScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/useAdminCreateVehicle.ts'),
  ]);

  assert.ok(hook.includes('normalizeVehicleName(form.name)'));
  assert.ok(hook.includes('normalizeVehicleRegistrationNumber('));
  assert.ok(hook.includes("form.registrationNumber.replace(/[\\r\\n]+/g, ' ')"));
  assert.ok(hook.includes("errors.name = 'Вкажіть назву борта'"));
  assert.ok(hook.includes("errors.registrationNumber = 'Вкажіть державний номер'"));
  assert.ok(hook.includes("errors.serviceClass = 'Оберіть клас борта'"));
  assert.ok(hook.includes('VEHICLE_REGISTRATION_NUMBER_ALREADY_EXISTS'));
  assert.ok(hook.includes("field: 'registrationNumber'"));
  assert.ok(hook.includes('Борт із таким державним номером уже існує'));
  assert.ok(screen.includes('visibleFieldErrors.registrationNumber'));
  assert.ok(screen.includes('visibleFieldErrors.name'));
  assert.ok(screen.includes('submitAttempted'));
});

test('admin vehicle create submit uses AdminVehiclesService once, idempotency and response id navigation', async () => {
  const [screen, hook, adminScreen] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminCreateVehicleScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/useAdminCreateVehicle.ts'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminScreen.tsx'),
  ]);

  assert.ok(hook.includes('service.createVehicle(normalizedInput, { idempotencyKey })'));
  assert.ok(hook.includes('const idempotencyKey = createIdempotencyKey();'));
  assert.ok(hook.includes('if (isCreatingRef.current)'));
  assert.ok(hook.includes('isCreatingRef.current = true'));
  assert.ok(hook.includes('isCreatingRef.current = false'));
  assert.ok(screen.includes('disabled={isCreating}'));
  assert.ok(screen.includes('loading={isCreating}'));
  assert.ok(screen.includes('const createdVehicle = await submit();'));
  assert.ok(screen.includes('onCreated(createdVehicle);'));
  assert.ok(adminScreen.includes('const completeAdminVehicleCreate = useCallback'));
  assert.ok(adminScreen.includes('refreshAdminVehicles();'));
  assert.ok(adminScreen.includes('setSelectedVehicleId(vehicle.id);'));
  assert.ok(adminScreen.includes('setIsVehicleCreateOpen(false);'));
  assert.ok(adminScreen.includes('setIsVehicleDetailOpen(true);'));
  assert.equal(screen.includes('adminVehicleFixtures'), false);
  assert.equal(hook.includes('adminVehicleFixtures'), false);
});

test('admin vehicle cards open a service-driven detail screen inside the vehicles tab', async () => {
  const [screen, card, adminScreen, detail, hook] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminVehiclesScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/logist/LogistVehicleResourceCard.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminVehicleDetailScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/useAdminVehicleDetail.ts'),
  ]);

  assert.ok(screen.includes('onVehiclePress?(vehicleId: string): void'));
  assert.ok(screen.includes('onPress={() => onVehiclePress?.(item.id)}'));
  assert.ok(card.includes('onPress(): void'));
  assert.ok(card.includes('onPress={onPress}'));
  assert.ok(card.includes('accessibilityRole="button"'));
  assert.ok(card.includes("ios: 'chevron.right'"));
  assert.ok(adminScreen.includes('const [selectedVehicleId, setSelectedVehicleId]'));
  assert.ok(adminScreen.includes('const [isVehicleDetailOpen, setIsVehicleDetailOpen]'));
  assert.ok(adminScreen.includes('vehicleWorkspaceAnimatedStyle'));
  assert.ok(adminScreen.includes('<AdminVehicleDetailScreen'));
  assert.ok(adminScreen.includes('onVehiclePress={openAdminVehicle}'));
  assert.ok(adminScreen.includes('reloadKey={vehiclesReloadKey}'));
  assert.ok(adminScreen.includes("ADMIN_TABS[index].key === 'vehicles'"));
  assert.ok(detail.includes('vehicleId: string'));
  assert.ok(detail.includes('useAdminVehicleDetail(vehicleId, service, reloadKey)'));
  assert.ok(hook.includes('service.getVehicle(vehicleId)'));
  assert.ok(hook.includes('service.listVehicleShiftHistory(vehicleId)'));
  assert.ok(hook.includes('service.listVehicleMaintenanceHistory(vehicleId)'));
  assert.ok(hook.includes('service.listVehicleLifecycleHistory(vehicleId)'));
  assert.equal(detail.includes('adminVehicleFixtures'), false);
  assert.equal(screen.includes('adminVehicleFixtures'), false);
});

test('vehicle management actions are explicitly limited to the admin workspace', async () => {
  const [detail, routes] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminVehicleDetailScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminRouteScreens.tsx'),
  ]);

  assert.ok(detail.includes('canManageVehicles?: boolean'));
  assert.ok(detail.includes('canManageVehicles = true'));
  assert.ok(detail.includes("canManageVehicles && canUseAdminVehiclesCapability(service, 'edit')"));
  assert.ok(detail.includes("vehicle?.status === 'maintenance'"));
  assert.ok(detail.includes("option.value === 'available'"));
  assert.ok(detail.includes('onOpenActions={\n            canManageVehicles ? () => setActionsVisible(true) : undefined\n          }'));
  assert.ok(routes.includes("canManageVehicles={workspace === 'admin'}"));
  assert.ok(routes.includes('<Redirect href={`/(app)/logist/resources/${id}`} />'));
});

test('admin vehicle detail renders only approved vehicle fields and labels', async () => {
  const [detail, card] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminVehicleDetailScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminVehicleCard.tsx'),
  ]);

  for (const text of [
    'Борт {vehicle.registrationNumber}',
    'vehicle.name',
    'vehicle.serviceClass',
    'getVehicleServiceClassLabel(vehicle.serviceClass)',
    "standard: 'Стандартний'",
    "vip: 'VIP'",
    "available: 'Вільний'",
    "in_use: 'У зміні'",
    "maintenance: 'Ремонт'",
    "inactive: 'Неактивний'",
    'Водія не призначено',
    'Активної зміни немає',
    'Технічний стан',
    'Справний',
    'На ремонті',
    'У зміні',
    'Неактивний',
  ]) {
    assert.ok(`${detail}\n${card}`.includes(text), text);
  }

  assert.equal(detail.includes('На рейсі'), false);
  assert.equal(detail.includes('activeOrder'), false);
  assert.equal(detail.includes('lastInspectionAt'), false);
  assert.equal(detail.includes('Mercedes Sprinter'), false);
  assert.equal(detail.includes('Для замовлень VIP'), false);
});

test('admin vehicle detail uses canonical repair reason presentation everywhere', async () => {
  const [detail, historyPresentation] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminVehicleDetailScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/vehicleHistoryPresentation.ts'),
  ]);

  assert.ok(detail.includes('formatStoredBreakdownDescription'));
  assert.ok(
    detail.includes(
      'repairReason ?? technicalState.subtitle}',
    ),
  );
  assert.ok(
    detail.includes(
      '`Технічний стан: ${technicalState.value}. Причина ремонту: ${repairReason}`',
    ),
  );
  assert.ok(
    historyPresentation.includes('formatStoredBreakdownDescription(item.description)'),
  );
  assert.ok(
    historyPresentation.includes('`Борт переведено в ремонт: ${description}`'),
  );
  assert.ok(
    historyPresentation.includes('`Ремонт завершено: ${description}`'),
  );
});

test('admin vehicle detail requires the shared breakdown questionnaire before maintenance', async () => {
  const [detail, hook, optionSheet, reasonPicker] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminVehicleDetailScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/useAdminVehicleDetail.ts'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminOptionSheet.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/driver/components/ReasonPickerModal.tsx'),
  ]);

  assert.ok(detail.includes('technicalStatusOptions'));
  assert.ok(detail.includes("{ label: 'Справний', value: 'available' }"));
  assert.ok(detail.includes("{ label: 'На ремонті', value: 'maintenance' }"));
  assert.equal(detail.includes("value: 'in_use'"), false);
  assert.equal(detail.includes("value: 'inactive'"), false);
  assert.equal(detail.includes('На рейсі'), false);
  assert.ok(detail.includes('<AdminOptionSheet'));
  assert.ok(detail.includes('title="Змінити технічний стан"'));
  assert.ok(detail.includes('setTechnicalStatusAfterSheetClose(nextStatus)'));
  assert.ok(detail.includes('setMaintenanceQuestionnaireVisible(true)'));
  assert.ok(detail.includes('<ReasonPickerModal<BreakdownReason>'));
  assert.ok(detail.includes('options={breakdownReasonOptions}'));
  assert.ok(detail.includes('title="Що сталося з автомобілем?"'));
  assert.ok(detail.includes('Перевести борт у ремонт?'));
  assert.ok(detail.includes('Перевести у ремонт'));
  assert.ok(detail.includes('Причина ремонту'));
  assert.ok(detail.includes('Змінити технічний стан?'));
  assert.ok(detail.includes('confirmLabel="Зберегти"'));
  assert.ok(detail.includes("actionLoading === 'maintenance'"));
  assert.ok(detail.includes("'Відкриє зміну технічного стану борта'"));
  assert.ok(optionSheet.includes('DriverModal'));
  assert.ok(optionSheet.includes('optionRowSelected'));
  assert.ok(optionSheet.includes('accessibilityState={{ selected: isSelected, disabled: loading }}'));
  assert.ok(hook.includes('service.startMaintenance('));
  assert.ok(hook.includes('expectedVersion: sourceVehicle.version'));
  assert.ok(hook.includes("createIdempotencyKey('maintenance')"));
  assert.ok(hook.includes('actionInFlightRef.current'));
  assert.ok(hook.includes('isPotentiallyAmbiguousMutationError'));
  assert.ok(hook.includes('service.getVehicle(sourceVehicle.id)'));
  assert.ok(hook.includes('freshVehicle.status === \'maintenance\''));
  assert.ok(reasonPicker.includes('requiresComment = selectedReason === \'other\''));
  assert.ok(reasonPicker.includes('Коротко опишіть іншу причину'));
});

test('admin vehicle detail exposes edit action through overflow menu without blocking overlays', async () => {
  const [detail, adminScreen] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminVehicleDetailScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminScreen.tsx'),
  ]);

  assert.ok(detail.includes('onEditVehicle(vehicleId: string): void'));
  assert.ok(detail.includes('const [editAfterActionsClose, setEditAfterActionsClose]'));
  assert.ok(detail.includes('const openEditFromActions = () => {'));
  assert.ok(detail.includes('setEditAfterActionsClose(true);'));
  assert.ok(detail.includes('setActionsVisible(false);'));
  assert.ok(detail.includes('onClosed={finishActionsClose}'));
  assert.ok(detail.includes('if (editAfterActionsClose)'));
  assert.ok(detail.includes('onEditVehicle(vehicle.id);'));
  assert.ok(detail.includes('accessibilityLabel="Редагувати борт"'));
  assert.ok(detail.includes('label="Редагувати борт"'));
  assert.ok(adminScreen.includes('onEditVehicle={openAdminVehicleEdit}'));
});

test('admin vehicle edit screen is wired as a third vehicles workspace page', async () => {
  const adminScreen = await readRepositoryFile(
    'apps/fleet-mobile/src/features/admin/AdminScreen.tsx',
  );

  assert.ok(adminScreen.includes('import { AdminEditVehicleScreen }'));
  assert.ok(adminScreen.includes('const [isVehicleEditOpen, setIsVehicleEditOpen]'));
  assert.ok(adminScreen.includes('const [vehicleDetailReloadKey, setVehicleDetailReloadKey]'));
  assert.ok(adminScreen.includes('const openAdminVehicleEdit = useCallback'));
  assert.ok(adminScreen.includes('const closeAdminVehicleEdit = useCallback'));
  assert.ok(adminScreen.includes('const completeAdminVehicleEdit = useCallback'));
  assert.ok(adminScreen.includes('const refreshAdminVehicleDetail = useCallback'));
  assert.ok(adminScreen.includes('const vehiclePageDepth = isVehicleEditOpen'));
  assert.ok(adminScreen.includes('{ width: viewportWidth * 3 }'));
  assert.ok(adminScreen.includes('vehiclePageDepth !== 2'));
  assert.ok(adminScreen.includes('<AdminEditVehicleScreen'));
  assert.ok(adminScreen.includes('onSaved={completeAdminVehicleEdit}'));
  assert.ok(adminScreen.includes('reloadKey={vehicleDetailReloadKey}'));
  assert.ok(adminScreen.includes('refreshAdminVehicles();'));
  assert.ok(adminScreen.includes('refreshAdminVehicleDetail();'));
});

test('admin vehicle edit form contains only approved editable vehicle fields', async () => {
  const [screen, hook, createHook] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminEditVehicleScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/useAdminEditVehicle.ts'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/useAdminCreateVehicle.ts'),
  ]);

  for (const text of [
    'Редагувати борт',
    'Назва борта',
    'Державний номер',
    'Клас борта',
    'Стандартний',
    'VIP',
  ]) {
    assert.ok(`${screen}\n${hook}\n${createHook}`.includes(text), text);
  }

  for (const forbidden of [
    'Технічний стан',
    'assignedDriver',
    'activeShift',
    'status:',
    'isActive',
    'Марка',
    'Модель',
    'VIN',
    'XL',
  ]) {
    assert.equal(screen.includes(forbidden), false, forbidden);
  }

  assert.ok(screen.includes('accessibilityRole="radio"'));
  assert.ok(screen.includes('accessibilityState={{ selected: isSelected }}'));
  assert.ok(screen.includes('ConfirmModal'));
  assert.ok(screen.includes('Вийти без збереження?'));
  assert.ok(screen.includes('Внесені зміни буде втрачено.'));
});

test('admin vehicle edit validation trims fields and maps duplicate registration to the number field', async () => {
  const [screen, hook] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminEditVehicleScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/useAdminEditVehicle.ts'),
  ]);

  assert.ok(hook.includes('normalizeVehicleName(form.name)'));
  assert.ok(hook.includes('normalizeVehicleRegistrationNumber('));
  assert.ok(hook.includes("form.registrationNumber.replace(/[\\r\\n]+/g, ' ')"));
  assert.ok(hook.includes("errors.name = 'Вкажіть назву борта'"));
  assert.ok(hook.includes("errors.registrationNumber = 'Вкажіть державний номер'"));
  assert.ok(hook.includes("errors.serviceClass = 'Оберіть клас борта'"));
  assert.ok(hook.includes('VEHICLE_REGISTRATION_NUMBER_ALREADY_EXISTS'));
  assert.ok(hook.includes("field: 'registrationNumber'"));
  assert.ok(hook.includes('Борт із таким державним номером уже існує'));
  assert.ok(screen.includes('visibleFieldErrors.registrationNumber'));
  assert.ok(screen.includes('visibleFieldErrors.name'));
  assert.ok(screen.includes('nameRef.current?.focus()'));
  assert.ok(screen.includes('registrationNumberRef.current?.focus()'));
});

test('admin vehicle edit submit uses expectedVersion, idempotency and response DTO', async () => {
  const [screen, hook] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminEditVehicleScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/useAdminEditVehicle.ts'),
  ]);

  assert.ok(hook.includes('service.updateVehicle('));
  assert.ok(hook.includes('expectedVersion: vehicle.version'));
  assert.ok(hook.includes('{ idempotencyKey }'));
  assert.ok(hook.includes("'mobile-admin-vehicle',"));
  assert.ok(hook.includes("'edit',"));
  assert.ok(hook.includes('if (!canSubmit || !vehicle || isSavingRef.current)'));
  assert.ok(hook.includes('isSavingRef.current = true'));
  assert.ok(hook.includes('isSavingRef.current = false'));
  assert.ok(hook.includes('const updatedForm = createFormFromVehicle(updatedVehicle);'));
  assert.ok(hook.includes('setVehicle(updatedVehicle);'));
  assert.ok(hook.includes('setInitialInput(toEditableVehicleInput(updatedForm));'));
  assert.ok(hook.includes('areEditableInputsEqual(currentInput, initialInput)'));
  assert.ok(screen.includes('disabled={!canSubmit}'));
  assert.ok(screen.includes('loading={isSaving || isRefreshing}'));
  assert.ok(screen.includes('const updatedVehicle = await submit();'));
  assert.ok(screen.includes('onSaved(updatedVehicle);'));
  assert.equal(hook.includes('version + 1'), false);
  assert.equal(hook.includes('adminVehicleFixtures'), false);
  assert.equal(screen.includes('adminVehicleFixtures'), false);
});

test('admin vehicle edit handles VERSION_CONFLICT and ambiguous mutation reconciliation', async () => {
  const hook = await readRepositoryFile(
    'apps/fleet-mobile/src/features/admin/useAdminEditVehicle.ts',
  );

  assert.ok(hook.includes('VERSION_CONFLICT'));
  assert.ok(hook.includes("await loadVehicle('refreshing')"));
  assert.ok(hook.includes('Дані борта вже змінилися. Перевірте актуальну інформацію та повторіть збереження.'));
  assert.ok(hook.includes('isPotentiallyAmbiguousMutationError'));
  assert.ok(hook.includes('const freshVehicle = await service.getVehicle(vehicle.id);'));
  assert.ok(hook.includes('areEditableInputsEqual(freshInput, desiredInput)'));
  assert.ok(hook.includes('return freshVehicle;'));
  assert.equal(hook.includes('retry mutation automatically'), false);
});

test('admin vehicle detail actions use approved service mutations and maintenance command', async () => {
  const [detail, hook, model, historyPresentation] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminVehicleDetailScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/useAdminVehicleDetail.ts'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/adminVehiclesModel.ts'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/vehicleHistoryPresentation.ts'),
  ]);

  assert.ok(model.includes('activateVehicle('));
  assert.ok(model.includes('deactivateVehicle('));
  assert.ok(model.includes('deleteVehicle('));
  assert.ok(model.includes('startMaintenance('));
  assert.ok(model.includes('assignDriver('));
  assert.ok(detail.includes('Повернути в роботу'));
  assert.equal(detail.includes('openReturnToWorkFromActions'), false);
  assert.ok(detail.includes('Деактивувати борт'));
  assert.equal(detail.includes('openDeactivateFromActions'), false);
  assert.equal(detail.includes('deactivateAfterActionsClose'), false);
  assert.equal(detail.includes('Видалити борт'), false);
  assert.ok(detail.includes('Дії з водієм'));
  assert.ok(detail.includes('Відкрити профіль водія'));
  assert.ok(detail.includes('Зняти закріплення з борта'));
  assert.ok(detail.includes('Зняти закріплення водія?'));
  assert.equal(detail.includes('Закріпити водія'), false);
  assert.equal(detail.includes('Закріпити водія за бортом?'), false);
  assert.ok(detail.includes('visible={unassignConfirmVisible}'));
  assert.ok(detail.includes('canUnassignDriver'));
  assert.ok(detail.includes('!vehicle.activeShift'));
  assert.ok(detail.includes('visible={returnConfirmVisible}'));
  assert.ok(detail.includes('visible={deactivateConfirmVisible}'));
  assert.equal(detail.includes('visible={deleteConfirmVisible}'), false);
  assert.ok(detail.includes('canReturnToWork'));
  assert.equal(detail.includes('canDelete'), false);
  assert.equal(detail.includes('openDeleteFromActions'), false);
  assert.equal(detail.includes("loading={actionLoading === 'delete'}"), false);
  assert.equal(detail.includes('VehicleActionsCard'), false);
  assert.equal(detail.includes('<Text style={styles.sectionTitle}>Дії</Text>'), false);
  assert.ok(detail.includes('vehicle.activeShift'));
  assert.equal(detail.includes('!vehicle.assignedDriver &&'), false);
  assert.equal(detail.includes('shiftHistory.length === 0'), false);
  assert.equal(detail.includes('maintenanceHistory.length === 0'), false);
  assert.ok(detail.includes('Історія борта'));
  assert.ok(detail.includes('<VehicleHistoryCard'));
  assert.ok(detail.includes('buildVehicleHistoryEvents'));
  assert.ok(historyPresentation.includes('shiftHistory.flatMap'));
  assert.ok(historyPresentation.includes('maintenanceHistory.flatMap'));
  assert.ok(historyPresentation.includes('lifecycleHistory.map'));
  assert.ok(hook.includes('expectedVersion: vehicle.version'));
  assert.ok(hook.includes("createIdempotencyKey('activate')"));
  assert.ok(hook.includes("createIdempotencyKey('deactivate')"));
  assert.ok(hook.includes("createIdempotencyKey('delete')"));
  assert.ok(hook.includes("createIdempotencyKey('technical_status')"));
  assert.ok(hook.includes("createIdempotencyKey('unassign_driver')"));
  assert.equal(hook.includes("createIdempotencyKey('assign_driver')"), false);
  assert.ok(hook.includes('VERSION_CONFLICT'));
  assert.ok(hook.includes("await loadVehicle('refreshing')"));
  assert.ok(detail.includes('Неможливо змінити технічний стан, поки триває активна зміна.'));
  assert.ok(detail.includes('Спочатку поверніть борт у роботу.'));
  assert.ok(detail.includes('startMaintenance'));
  assert.equal(detail.includes('completeMaintenance'), false);
  assert.equal(detail.includes('Позначити ремонт'), false);
  assert.equal(detail.includes('Призначити водія'), false);
});

test('admin vehicle detail covers loading, error, not found, refresh and back contracts', async () => {
  const detail = await readRepositoryFile(
    'apps/fleet-mobile/src/features/admin/AdminVehicleDetailScreen.tsx',
  );

  assert.ok(detail.includes('VehicleDetailSkeleton'));
  assert.ok(detail.includes('Завантажуємо борт'));
  assert.ok(detail.includes('Не вдалося завантажити борт'));
  assert.ok(detail.includes('Борт не знайдено'));
  assert.ok(detail.includes('Можливо, його було видалено або дані змінилися.'));
  assert.ok(detail.includes('Спробувати ще раз'));
  assert.ok(detail.includes('Повернутися до списку'));
  assert.ok(detail.includes('<RefreshControl'));
  assert.ok(detail.includes('void refresh();'));
  assert.ok(detail.includes('void completedOrders.refresh();'));
  assert.ok(detail.includes('BackHandler.addEventListener'));
  assert.ok(detail.includes('hardwareBackPress'));
  assert.ok(detail.includes('accessibilityLabel="Повернутися до списку бортів"'));
  assert.ok(detail.includes('accessibilityLabel="Додаткові дії з бортом"'));
  assert.ok(detail.includes('accessibilityState={{ disabled }}'));
  assert.equal(detail.includes('{undefined}'), false);
  assert.equal(detail.includes('{null}'), false);
});

test('admin vehicle assigned driver references a real worker id and opens the existing worker detail', async () => {
  const [adminScreen, detail, usersScreen, vehiclesModel, usersModel] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminVehicleDetailScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminUserList.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/adminVehiclesModel.ts'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/adminUsersModel.ts'),
  ]);

  assert.ok(vehiclesModel.includes('export interface VehicleDriverReference'));
  assert.ok(vehiclesModel.includes('id: string;'));
  assert.ok(vehiclesModel.includes('fullName: string;'));
  assert.ok(vehiclesModel.includes("assignedDriver: { id: 'admin-worker-driver-1'"));
  assert.ok(usersModel.includes("id: 'admin-worker-driver-1'"));
  assert.ok(detail.includes('onOpenAssignedDriver(userId: string): void'));
  assert.ok(detail.includes('const assignedDriverId = vehicle.assignedDriver?.id.trim()'));
  assert.ok(detail.includes('onOpenAssignedDriver(assignedDriverId)'));
  assert.equal(detail.includes('onOpenAssignedDriver(vehicle.assignedDriver?.fullName'), false);
  assert.ok(adminScreen.includes('const openAssignedDriverFromVehicle = useCallback'));
  assert.ok(adminScreen.includes('setSelectedUserId(nextUserId)'));
  assert.ok(adminScreen.includes("setUserDetailReturnTarget('vehicle-detail')"));
  assert.ok(adminScreen.includes('setIsPeopleDetailOpen(true)'));
  assert.ok(adminScreen.includes('setTabIndex(ADMIN_PEOPLE_TAB_INDEX)'));
  assert.ok(adminScreen.includes('onOpenAssignedDriver={openAssignedDriverFromVehicle}'));
  assert.ok(adminScreen.includes('vehicleService={adminVehiclesService}'));
  assert.ok(usersScreen.includes('export interface AdminUserListEntry'));
  assert.ok(usersScreen.includes('vehicle: VehicleDto | null'));
  assert.ok(usersScreen.includes('Борт: {vehicle.registrationNumber}'));
  assert.equal(adminScreen.includes('/admin/user'), false);
  assert.equal(adminScreen.includes('worker-detail'), false);
  assert.equal(adminScreen.includes('assignedDriver.fullName)'), false);
});

test('admin vehicle detail does not allow manual driver assignment', async () => {
  const [adminScreen, detail, hook] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminVehicleDetailScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/useAdminVehicleDetail.ts'),
  ]);

  assert.equal(detail.includes('title="Закріпити водія"'), false);
  assert.equal(detail.includes('title="Закріпити водія за бортом?"'), false);
  assert.equal(detail.includes("driver.status !== 'on_shift'"), false);
  assert.equal(detail.includes('vehicle.assignedDriver === null'), false);
  assert.equal(detail.includes("actionLoading === 'assign_driver'"), false);
  assert.equal(hook.includes("'assign_driver'"), false);
  assert.equal(hook.includes("createIdempotencyKey('assign_driver')"), false);
  assert.ok(detail.includes('Водій з’явиться після початку зміни'));
  assert.ok(adminScreen.includes('refreshAdminVehicles();\n                  refreshAdminUsers();'));
});

test('admin vehicle driver row is interactive only when a stable assigned driver id exists', async () => {
  const detail = await readRepositoryFile(
    'apps/fleet-mobile/src/features/admin/AdminVehicleDetailScreen.tsx',
  );

  assert.ok(detail.includes('const canOpenAssignedDriver = assignedDriverId.length > 0'));
  assert.ok(detail.includes('onPress={'));
  assert.ok(detail.includes('canOpenAssignedDriver'));
  assert.ok(detail.includes('accessibilityRole="button"'));
  assert.ok(detail.includes('Відкриє дії для закріпленого водія'));
  assert.ok(detail.includes('styles.infoChevron'));
  assert.ok(detail.includes("{isInteractive ? <Text style={styles.infoChevron}>›</Text> : null}"));
  assert.ok(detail.includes("vehicle.assignedDriver?.fullName ?? 'Водія не призначено'"));
  assert.equal(detail.includes('onPress={() => onOpenAssignedDriver(value)}'), false);
  assert.equal(detail.includes('registrationNumber as userId'), false);
});

test('assigned driver detail back flow returns to the previously opened vehicle detail', async () => {
  const adminScreen = await readRepositoryFile(
    'apps/fleet-mobile/src/features/admin/AdminScreen.tsx',
  );

  assert.ok(adminScreen.includes("'vehicle-detail' | null"));
  assert.ok(adminScreen.includes("userDetailReturnTarget === 'vehicle-detail'"));
  assert.ok(adminScreen.includes('setTabIndex(ADMIN_VEHICLES_TAB_INDEX)'));
  assert.ok(adminScreen.includes('setUserDetailReturnTarget(null)'));
  assert.ok(adminScreen.includes('setSelectedVehicleId(vehicleId)'));
  assert.ok(adminScreen.includes('setIsVehicleDetailOpen(true)'));
  assert.equal(adminScreen.includes('setIsVehicleDetailOpen(false);\n    setTabIndex(ADMIN_VEHICLES_TAB_INDEX)'), false);
});

test('archive preserves history, hides the board and restores it inactive with idempotency', async () => {
  const service = new MockAdminVehiclesService({
    vehicles: [adminVehicleFixtures[2]],
    lifecycleHistory: { [VEHICLE_1]: [{ id: 'previous', type: 'deactivated', description: 'Попередня подія', createdAt: '2026-01-01T00:00:00Z' }] },
  });
  const input = { expectedVersion: 1 };
  const options = { idempotencyKey: 'archive-1' };
  const archived = await service.archiveVehicle(VEHICLE_1, input, options);
  assert.ok(archived.archivedAt);
  assert.equal(archived.isActive, false);
  assert.equal(archived.status, 'inactive');
  assert.deepEqual(await service.archiveVehicle(VEHICLE_1, input, options), archived);
  assert.equal((await service.listVehicles()).items.length, 0);
  assert.equal((await service.listVehicles({ archiveState: 'archived' })).items.length, 1);
  assert.equal((await service.listVehicles({ archiveState: 'all' })).items.length, 1);
  await assert.rejects(service.activateVehicle(VEHICLE_1, { expectedVersion: archived.version }, { idempotencyKey: 'bad-activate' }), (error) => error.code === 'VEHICLE_ARCHIVED');
  const restored = await service.restoreVehicle(VEHICLE_1, { expectedVersion: archived.version }, { idempotencyKey: 'restore-1' });
  assert.equal(restored.archivedAt, null);
  assert.equal(restored.isActive, false);
  assert.equal(restored.status, 'inactive');
  assert.equal((await service.listVehicles()).items.length, 1);
  assert.deepEqual((await service.listVehicleLifecycleHistory(VEHICLE_1)).map((item) => item.type), ['restored', 'archived', 'deactivated']);
});

test('archive refuses active shifts, assigned drivers, open repairs and unfinished assignments', async () => {
  for (const [vehicle, code] of [
    [adminVehicleFixtures[0], 'VEHICLE_HAS_ACTIVE_SHIFT'],
    [adminVehicleFixtures[1], 'VEHICLE_HAS_ASSIGNED_DRIVER'],
    [{ ...adminVehicleFixtures[2], status: 'maintenance' }, 'VEHICLE_HAS_OPEN_MAINTENANCE'],
  ]) {
    const service = new MockAdminVehiclesService({ vehicles: [vehicle] });
    await assert.rejects(service.archiveVehicle(vehicle.id, { expectedVersion: vehicle.version }, { idempotencyKey: 'blocked' }), (error) => error.code === code);
    assert.equal((await service.getVehicle(vehicle.id)).archivedAt, undefined);
  }
  const service = new MockAdminVehiclesService({ vehicles: [adminVehicleFixtures[2]], hooks: { assertCanArchive: () => { throw new ApiError({ code: 'VEHICLE_HAS_ACTIVE_ASSIGNMENTS', kind: 'conflict', message: 'Blocked' }); } } });
  await assert.rejects(service.archiveVehicle(VEHICLE_1, { expectedVersion: 1 }, { idempotencyKey: 'blocked' }), (error) => error.code === 'VEHICLE_HAS_ACTIVE_ASSIGNMENTS');
});
