import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError } from '@project-fleet/api-client';

import { HttpAdminVehiclesService } from '../src/services/admin/httpAdminVehiclesService.ts';
import { InMemoryAdminRecentEventsJournal } from '../src/services/admin/adminRecentEventsJournal.ts';

const vehicle = {
  archivedAt: null,
  archivedByUserId: null,
  activeShift: null,
  assignedDriver: { fullName: 'Ірина Бондаренко', id: 'driver-1' },
  createdAt: '2026-07-27T08:00:00.000Z',
  id: 'vehicle-1',
  isActive: true,
  name: 'Cadillac Escalade',
  registrationNumber: 'AA 3344 МР',
  serviceClass: 'vip',
  status: 'available',
  updatedAt: '2026-07-27T08:30:00.000Z',
  version: 3,
};

class FakeTransport {
  constructor(responses) {
    this.responses = [...responses];
    this.requests = [];
  }

  async request(input) {
    this.requests.push(input);
    const response = this.responses.shift();
    if (response instanceof Error) {
      throw response;
    }
    return response;
  }
}

test('HTTP vehicles adapter reads, validates and locally filters the server list', async () => {
  const transport = new FakeTransport([
    [
      vehicle,
      {
        ...vehicle,
        id: 'vehicle-2',
        name: 'Mercedes-Benz Sprinter',
        registrationNumber: 'AA 1020 ВК',
        serviceClass: 'standard',
      },
    ],
  ]);
  const service = new HttpAdminVehiclesService(transport);

  const result = await service.listVehicles({ query: ' cadillac ', status: 'available' });

  assert.equal(service.isReadOnly, false);
  assert.deepEqual(service.capabilities, {
    assign_driver: true,
    create: true,
    edit: true,
    lifecycle: true,
    maintenance: true,
  });
  assert.deepEqual(transport.requests, [
    { authenticated: true, method: 'GET', path: '/api/v1/vehicles' },
  ]);
  assert.deepEqual(result.items.map((item) => item.id), ['vehicle-1']);
  assert.equal(result.items[0].serviceClass, 'vip');
  assert.equal(result.items[0].assignedDriver, null);
});

test('HTTP logist vehicles service exposes only assignment and maintenance capabilities', () => {
  const service = new HttpAdminVehiclesService(new FakeTransport([]), null, {
    capabilities: {
      assign_driver: true,
      create: false,
      edit: false,
      lifecycle: false,
      maintenance: true,
    },
  });

  assert.deepEqual(service.capabilities, {
    assign_driver: true,
    create: false,
    edit: false,
    lifecycle: false,
    maintenance: true,
  });
});

test('HTTP vehicles adapter reads a vehicle and both newest-first histories', async () => {
  const transport = new FakeTransport([
    vehicle,
    [
      {
        driver: { fullName: 'Ірина Бондаренко', id: 'driver-1' },
        endedAt: '2026-07-26T12:00:00.000Z',
        id: 'shift-old',
        startedAt: '2026-07-26T08:00:00.000Z',
        status: 'completed',
      },
      {
        driver: { fullName: 'Ірина Бондаренко', id: 'driver-1' },
        endedAt: null,
        id: 'shift-new',
        startedAt: '2026-07-27T08:00:00.000Z',
        status: 'active',
      },
    ],
    [
      {
        completedAt: '2026-07-25T10:00:00.000Z',
        description: 'Електрика',
        id: 'maintenance-old',
        startedAt: '2026-07-25T08:00:00.000Z',
        status: 'completed',
      },
      {
        completedAt: null,
        description: 'Діагностика',
        id: 'maintenance-new',
        startedAt: '2026-07-27T09:00:00.000Z',
        status: 'open',
      },
    ],
    [
      {
        action: 'vehicle.deactivate',
        createdAt: '2026-07-26T11:00:00.000Z',
        entityId: 'vehicle-1',
        entityType: 'vehicle',
        id: 'audit-deactivate',
      },
      {
        action: 'vehicle.update',
        createdAt: '2026-07-26T12:00:00.000Z',
        entityId: 'vehicle-1',
        entityType: 'vehicle',
        id: 'audit-update',
      },
      {
        action: 'vehicle.activate',
        createdAt: '2026-07-27T10:00:00.000Z',
        entityId: 'vehicle-1',
        entityType: 'vehicle',
        id: 'audit-activate',
      },
    ],
  ]);
  const service = new HttpAdminVehiclesService(transport);

  const [detail, shifts, maintenance, lifecycle] = await Promise.all([
    service.getVehicle('vehicle / 1'),
    service.listVehicleShiftHistory('vehicle / 1'),
    service.listVehicleMaintenanceHistory('vehicle / 1'),
    service.listVehicleLifecycleHistory('vehicle / 1'),
  ]);

  assert.equal(detail.id, 'vehicle-1');
  assert.equal(detail.assignedDriver, null);
  assert.deepEqual(shifts.map((item) => item.id), ['shift-new', 'shift-old']);
  assert.deepEqual(maintenance.map((item) => item.id), [
    'maintenance-new',
    'maintenance-old',
  ]);
  assert.deepEqual(lifecycle.map((item) => item.id), [
    'audit-activate',
    'audit-deactivate',
  ]);
  assert.deepEqual(lifecycle.map((item) => item.type), [
    'activated',
    'deactivated',
  ]);
  assert.deepEqual(
    transport.requests.map((request) => request.path).sort(),
    [
      '/api/v1/audit?entityId=vehicle+%2F+1&entityType=vehicle',
      '/api/v1/vehicles/vehicle%20%2F%201',
      '/api/v1/vehicles/vehicle%20%2F%201/maintenance-history',
      '/api/v1/vehicles/vehicle%20%2F%201/shifts',
    ].sort(),
  );
});

test('HTTP vehicles adapter creates and edits only the approved Vehicle fields', async () => {
  const createdVehicle = { ...vehicle, id: 'vehicle-created', version: 1 };
  const updatedVehicle = {
    ...createdVehicle,
    name: 'Cadillac Escalade VIP',
    registrationNumber: 'AA 7777 МР',
    version: 2,
  };
  const transport = new FakeTransport([createdVehicle, updatedVehicle]);
  const recentEvents = new InMemoryAdminRecentEventsJournal();
  const service = new HttpAdminVehiclesService(transport, recentEvents);

  const created = await service.createVehicle(
    {
      name: 'Cadillac Escalade',
      registrationNumber: 'AA 3344 МР',
      serviceClass: 'vip',
    },
    { idempotencyKey: 'vehicle-create-key' },
  );
  const updated = await service.updateVehicle(
    created.id,
    {
      expectedVersion: created.version,
      name: 'Cadillac Escalade VIP',
      registrationNumber: 'AA 7777 МР',
      serviceClass: 'vip',
    },
    { idempotencyKey: 'vehicle-edit-key' },
  );

  assert.equal(updated.version, 2);
  assert.deepEqual(
    recentEvents.getEvents().map(({ description, title }) => ({
      description,
      title,
    })),
    [
      {
        description: 'AA 7777 МР · Змінено номер або клас',
        title: 'Борт оновлено',
      },
      {
        description: 'AA 3344 МР · VIP',
        title: 'Борт створено',
      },
    ],
  );
  assert.deepEqual(transport.requests, [
    {
      authenticated: true,
      body: {
        name: 'Cadillac Escalade',
        registrationNumber: 'AA 3344 МР',
        serviceClass: 'vip',
      },
      idempotencyKey: 'vehicle-create-key',
      method: 'POST',
      path: '/api/v1/vehicles',
    },
    {
      authenticated: true,
      body: {
        expectedVersion: 1,
        name: 'Cadillac Escalade VIP',
        registrationNumber: 'AA 7777 МР',
        serviceClass: 'vip',
      },
      idempotencyKey: 'vehicle-edit-key',
      method: 'PATCH',
      path: '/api/v1/vehicles/vehicle-created',
    },
  ]);
});

test('HTTP vehicles adapter preserves VERSION_CONFLICT from ordinary PATCH', async () => {
  const conflict = new ApiError({
    code: 'VERSION_CONFLICT',
    kind: 'conflict',
    status: 409,
  });
  const transport = new FakeTransport([conflict]);
  const service = new HttpAdminVehiclesService(transport);

  await assert.rejects(
    () =>
      service.updateVehicle(
        'vehicle-1',
        { expectedVersion: 3, name: 'Оновлена назва' },
        { idempotencyKey: 'vehicle-conflict-key' },
      ),
    (error) => error === conflict,
  );
  assert.equal(transport.requests.length, 1);
  assert.equal(transport.requests[0].body.expectedVersion, 3);
});

test('HTTP vehicles adapter connects maintenance and lifecycle commands', async () => {
  const maintenanceVehicle = {
    ...vehicle,
    status: 'maintenance',
    version: 4,
  };
  const restoredVehicle = {
    ...maintenanceVehicle,
    status: 'available',
    version: 5,
  };
  const inactiveVehicle = {
    ...restoredVehicle,
    isActive: false,
    status: 'inactive',
    version: 6,
  };
  const activatedVehicle = {
    ...inactiveVehicle,
    isActive: true,
    status: 'available',
    version: 7,
  };
  const transport = new FakeTransport([
    maintenanceVehicle,
    restoredVehicle,
    inactiveVehicle,
    activatedVehicle,
    { deleted: true, id: 'vehicle / 1' },
  ]);
  const service = new HttpAdminVehiclesService(transport);

  await service.startMaintenance(
    'vehicle / 1',
    { comment: 'Потрібна перевірка', expectedVersion: 3, reason: 'wheel' },
    { idempotencyKey: 'maintenance-start-key' },
  );
  await service.completeMaintenance(
    'vehicle / 1',
    { expectedVersion: 4 },
    { idempotencyKey: 'maintenance-complete-key' },
  );
  await service.deactivateVehicle(
    'vehicle / 1',
    { expectedVersion: 5 },
    { idempotencyKey: 'vehicle-deactivate-key' },
  );
  await service.activateVehicle(
    'vehicle / 1',
    { expectedVersion: 6 },
    { idempotencyKey: 'vehicle-activate-key' },
  );
  await service.deleteVehicle(
    'vehicle / 1',
    { expectedVersion: 7 },
    { idempotencyKey: 'vehicle-delete-key' },
  );

  assert.deepEqual(transport.requests, [
    {
      authenticated: true,
      body: {
        comment: 'Потрібна перевірка',
        expectedVersion: 3,
        reasonCode: 'tire',
      },
      idempotencyKey: 'maintenance-start-key',
      method: 'POST',
      path: '/api/v1/vehicles/vehicle%20%2F%201/maintenance/start',
    },
    {
      authenticated: true,
      body: { expectedVersion: 4 },
      idempotencyKey: 'maintenance-complete-key',
      method: 'POST',
      path: '/api/v1/vehicles/vehicle%20%2F%201/maintenance/complete',
    },
    {
      authenticated: true,
      body: { expectedVersion: 5 },
      idempotencyKey: 'vehicle-deactivate-key',
      method: 'POST',
      path: '/api/v1/vehicles/vehicle%20%2F%201/deactivate',
    },
    {
      authenticated: true,
      body: { expectedVersion: 6 },
      idempotencyKey: 'vehicle-activate-key',
      method: 'POST',
      path: '/api/v1/vehicles/vehicle%20%2F%201/activate',
    },
    {
      authenticated: true,
      body: { expectedVersion: 7 },
      idempotencyKey: 'vehicle-delete-key',
      method: 'DELETE',
      path: '/api/v1/vehicles/vehicle%20%2F%201',
    },
  ]);
});

test('HTTP vehicles adapter sends a non-empty maintenance comment for predefined reasons', async () => {
  const transport = new FakeTransport([{ ...vehicle, status: 'maintenance' }]);
  const service = new HttpAdminVehiclesService(transport);

  await service.startMaintenance(
    'vehicle-1',
    { comment: '', expectedVersion: 3, reason: 'wheel' },
    { idempotencyKey: 'maintenance-start-empty-comment' },
  );

  assert.deepEqual(transport.requests[0].body, {
    comment: 'Колесо',
    expectedVersion: 3,
    reasonCode: 'tire',
  });
});

test('HTTP vehicles adapter assigns and removes a driver with the returned DTO as source of truth', async () => {
  const assigned = {
    ...vehicle,
    activeShift: {
      id: 'shift-1',
      startedAt: '2026-07-27T08:00:00.000Z',
    },
    assignedDriver: { fullName: 'Олег Петренко', id: 'driver-2' },
    status: 'in_use',
    version: 4,
  };
  const unassigned = {
    ...assigned,
    activeShift: null,
    assignedDriver: null,
    status: 'available',
    version: 5,
  };
  const transport = new FakeTransport([assigned, unassigned]);
  const service = new HttpAdminVehiclesService(transport);

  assert.deepEqual(
    await service.assignDriver(
      'vehicle / 1',
      {
        assignedDriver: { fullName: 'Олег Петренко', id: 'driver-2' },
        expectedVersion: 3,
      },
      { idempotencyKey: 'vehicle-assign-driver' },
    ),
    assigned,
  );
  assert.deepEqual(
    await service.assignDriver(
      'vehicle / 1',
      { assignedDriver: null, expectedVersion: 4 },
      { idempotencyKey: 'vehicle-unassign-driver' },
    ),
    unassigned,
  );
  assert.deepEqual(transport.requests, [
    {
      authenticated: true,
      body: { driverId: 'driver-2', expectedVersion: 3 },
      idempotencyKey: 'vehicle-assign-driver',
      method: 'PUT',
      path: '/api/v1/vehicles/vehicle%20%2F%201/assigned-driver',
    },
    {
      authenticated: true,
      body: { expectedVersion: 4 },
      idempotencyKey: 'vehicle-unassign-driver',
      method: 'DELETE',
      path: '/api/v1/vehicles/vehicle%20%2F%201/assigned-driver',
    },
  ]);
});

test('HTTP vehicles adapter rejects malformed DTOs and retains later-stage command boundary', async () => {
  const transport = new FakeTransport([
    [{ ...vehicle, serviceClass: 'xl' }],
  ]);
  const service = new HttpAdminVehiclesService(transport);

  await assert.rejects(
    () => service.listVehicles(),
    (error) => error instanceof ApiError && error.code === 'ADMIN_VEHICLES_RESPONSE_INVALID',
  );
  assert.equal(transport.requests.length, 1);
});

test('HTTP archive and restore send versioned idempotent commands and preserve archive fields', async () => {
  const archived = { ...vehicle, archivedAt: '2026-12-04T10:00:00Z', archivedByUserId: 'admin-1', isActive: false, status: 'inactive', version: 4 };
  const restored = { ...archived, archivedAt: null, archivedByUserId: null, version: 5 };
  const transport = new FakeTransport([archived, [archived], restored, [
    { id: 'audit-1', action: 'vehicle.archived', createdAt: archived.archivedAt },
    { id: 'audit-2', action: 'vehicle.restored', createdAt: '2026-12-04T11:00:00Z' },
  ]]);
  const service = new HttpAdminVehiclesService(transport);
  assert.equal((await service.archiveVehicle(vehicle.id, { expectedVersion: 3 }, { idempotencyKey: 'archive-1' })).archivedAt, archived.archivedAt);
  const result = await service.listVehicles({ archiveState: 'archived' });
  assert.equal(result.items[0].archivedByUserId, 'admin-1');
  assert.equal((await service.restoreVehicle(vehicle.id, { expectedVersion: 4 }, { idempotencyKey: 'restore-1' })).isActive, false);
  assert.deepEqual(transport.requests.slice(0, 3), [
    { authenticated: true, method: 'POST', path: '/api/v1/vehicles/vehicle-1/archive', body: { expectedVersion: 3 }, idempotencyKey: 'archive-1' },
    { authenticated: true, method: 'GET', path: '/api/v1/vehicles', query: { archiveState: 'archived' } },
    { authenticated: true, method: 'POST', path: '/api/v1/vehicles/vehicle-1/restore', body: { expectedVersion: 4 }, idempotencyKey: 'restore-1' },
  ]);
  const history = await service.listVehicleLifecycleHistory(vehicle.id);
  assert.deepEqual(history.map((item) => item.type).sort(), ['archived', 'restored']);
});
