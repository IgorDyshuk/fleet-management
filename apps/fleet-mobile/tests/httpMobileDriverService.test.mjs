import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError } from '@project-fleet/api-client';

import { HttpMobileDriverService } from '../src/services/driver/httpMobileDriverService.ts';

const vehicle = {
  activeShift: null,
  assignedDriver: { fullName: 'Олег Петренко', id: 'driver-1' },
  createdAt: '2026-07-27T08:00:00.000Z',
  id: 'vehicle-1',
  isActive: true,
  name: 'Cadillac Escalade',
  registrationNumber: 'AA 3344 MP',
  serviceClass: 'vip',
  status: 'available',
  updatedAt: '2026-07-27T08:00:00.000Z',
  version: 3,
};

const shift = {
  deviceId: 'device-1',
  driverId: 'driver-1',
  endedAt: null,
  id: 'shift-1',
  orders: [],
  startedAt: '2026-07-27T08:00:00.000Z',
  status: 'active',
  vehicleId: 'vehicle-1',
  version: 2,
};

const currentUser = {
  email: null,
  firstName: 'Олег',
  fullName: 'Олег Петренко',
  id: 'driver-1',
  isActive: true,
  lastName: 'Петренко',
  lastVehicleId: null,
  mustChangePassword: false,
  phone: '+380670000001',
  profileCompleted: true,
  role: 'driver',
  version: 1,
};

const driverOrder = {
  activeAssignment: {
    confirmationExpiresAt: '2026-08-12T09:05:00.000Z',
    id: 'assignment-1',
    status: 'pending_driver',
    vehicleId: 'vehicle-1',
  },
  createdAt: '2026-08-12T08:00:00.000Z',
  createdBy: { id: 'logist-1', name: 'Олена Кравченко', role: 'logist' },
  customerName: 'Марія Коваль',
  customerPhone: '+380671234567',
  deceasedWeightKg: 85,
  destinationAddress: 'Київський крематорій, вул. Байкова, 16',
  dispatcherComment: 'Під’їзд з двору.',
  driverTrip: { id: 'trip-1', version: 7 },
  historyCount: 2,
  id: 'order-1',
  operationType: { code: 'mortuary_pickup', id: 'operation-1', name: 'Забір у морг' },
  pickupAddress: 'вул. Велика Васильківська, 102',
  priority: 'urgent',
  publicNumber: 'PF-2026-000001',
  scheduledAt: '2026-08-12T09:15:00.000Z',
  scheduledEndAt: '2026-08-12T10:45:00.000Z',
  serviceClass: 'vip',
  status: 'assigned',
  tripStage: 'pending_driver',
  updatedAt: '2026-08-12T08:01:00.000Z',
  version: 4,
  workflowStatus: 'pending_driver',
};

class FakeTransport {
  constructor(respond) {
    this.respond = respond;
    this.requests = [];
  }

  async request(input) {
    this.requests.push(input);
    return this.respond(input);
  }
}

const deviceIdentity = {
  async getDeviceInfo() {
    return {
      appVersion: '1.0.0',
      buildNumber: '1',
      installationId: 'installation-1',
      platform: 'ios',
    };
  },
};

test('HTTP driver bootstrap is explicitly unavailable to logist sessions', () => {
  const service = new HttpMobileDriverService(
    new FakeTransport(() => null),
    deviceIdentity,
  );

  assert.deepEqual(service.bootstrapRoles, ['driver']);
  assert.equal(service.pollingIntervalMs, 2_000);
});

test('HTTP driver service maps the authenticated driver, real vehicles and current shift', async () => {
  const activeVehicle = {
    ...vehicle,
    activeShift: {
      id: shift.id,
      startedAt: shift.startedAt,
    },
    status: 'in_use',
  };
  const transport = new FakeTransport(({ path }) => {
    if (path === '/api/v1/me') return currentUser;
    if (path === '/api/v1/vehicles') return [activeVehicle];
    if (path === '/api/v1/shifts/current') return shift;
    if (path === '/api/v1/shifts/my/last-completed') return null;
    if (path === '/api/v1/orders') return [];
    throw new Error(`Unexpected request: ${path}`);
  });
  const service = new HttpMobileDriverService(transport, deviceIdentity);

  const snapshot = await service.getBootstrapState();

  assert.deepEqual(snapshot.users, [
    {
      fullName: 'Олег Петренко',
      id: 'driver-1',
      isActive: true,
      lastVehicleId: 'vehicle-1',
      role: 'driver',
    },
  ]);
  assert.deepEqual(snapshot.vehicles, [
    {
      assignedDriverId: 'driver-1',
      boardNumber: 'Cadillac Escalade',
      id: 'vehicle-1',
      model: 'VIP',
      operationalStatus: 'ready',
      plateNumber: 'AA 3344 MP',
      supportsStandard: true,
      supportsXl: false,
    },
  ]);
  assert.deepEqual(snapshot.shifts, [
    {
      driverId: 'driver-1',
      endedAt: null,
      endedByUserId: null,
      endReason: null,
      id: 'shift-1',
      startedAt: '2026-07-27T08:00:00.000Z',
      status: 'active',
      vehicleId: 'vehicle-1',
    },
  ]);
  assert.equal(snapshot.trips.length, 0);
  assert.deepEqual(
    transport.requests.map((request) => request.path).sort(),
    [
      '/api/v1/me',
      '/api/v1/orders',
      '/api/v1/shifts/current',
      '/api/v1/shifts/my/last-completed',
      '/api/v1/vehicles',
    ].sort(),
  );
});

test('HTTP driver service exposes only the active board plan and keeps money out of trips', async () => {
  const activeVehicle = {
    ...vehicle,
    activeShift: { id: shift.id, startedAt: shift.startedAt },
    status: 'in_use',
  };
  const transport = new FakeTransport(({ path }) => {
    if (path === '/api/v1/me') return currentUser;
    if (path === '/api/v1/vehicles') return [activeVehicle];
    if (path === '/api/v1/shifts/current') return shift;
    if (path === '/api/v1/shifts/my/last-completed') return null;
    if (path === '/api/v1/orders') {
      return [
        driverOrder,
        {
          ...driverOrder,
          activeAssignment: { ...driverOrder.activeAssignment, vehicleId: 'vehicle-other' },
          id: 'order-other',
          publicNumber: 'PF-2026-000002',
        },
      ];
    }
    throw new Error(`Unexpected request: ${path}`);
  });

  const snapshot = await new HttpMobileDriverService(
    transport,
    deviceIdentity,
  ).getBootstrapState();

  assert.deepEqual(snapshot.trips, [
    {
      assignmentId: 'assignment-1',
      completedAt: null,
      confirmationExpiresAt: '2026-08-12T09:05:00.000Z',
      customerName: 'Марія Коваль',
      customerPhone: '+380671234567',
      destinationAddress: 'Київський крематорій, вул. Байкова, 16',
      dispatcherComment: 'Під’їзд з двору.',
      id: 'trip-1',
      operationName: 'Забір у морг',
      orderId: 'order-1',
      orderNumber: 'PF-2026-000001',
      pickupAddress: 'вул. Велика Васильківська, 102',
      priority: 'urgent',
      rejectionComment: null,
      rejectionReason: null,
      scheduledAt: '2026-08-12T09:15:00.000Z',
      scheduledEndAt: '2026-08-12T10:45:00.000Z',
      serviceClass: 'vip',
      status: 'pending_driver',
      vehicleId: 'vehicle-1',
    },
  ]);
  assert.equal('size' in snapshot.trips[0], false);
  assert.equal('clientPriceMinor' in snapshot.trips[0], false);
  assert.equal('plannedExecutorPaymentMinor' in snapshot.trips[0], false);
});

test('HTTP driver service keeps an in-progress trip when the server uses the assignment alias', async () => {
  const activeVehicle = {
    ...vehicle,
    activeShift: { id: shift.id, startedAt: shift.startedAt },
    status: 'in_use',
  };
  const transport = new FakeTransport(({ path }) => {
    if (path === '/api/v1/me') return currentUser;
    if (path === '/api/v1/vehicles') return [activeVehicle];
    if (path === '/api/v1/shifts/current') return shift;
    if (path === '/api/v1/shifts/my/last-completed') return null;
    if (path === '/api/v1/orders') {
      const { activeAssignment, ...orderWithoutActiveAssignment } = driverOrder;
      return [{
        ...orderWithoutActiveAssignment,
        assignment: { ...activeAssignment, status: 'confirmed' },
        driverTrip: { id: 'trip-in-progress', status: 'departed_to_pickup', version: 8 },
        priority: 'planned',
        status: 'in_progress',
        tripStage: 'departed_to_pickup',
        workflowStatus: 'departed_to_pickup',
      }];
    }
    throw new Error(`Unexpected request: ${path}`);
  });

  const snapshot = await new HttpMobileDriverService(
    transport,
    deviceIdentity,
  ).getBootstrapState();

  assert.equal(snapshot.trips.length, 1);
  assert.equal(snapshot.trips[0].id, 'trip-in-progress');
  assert.equal(snapshot.trips[0].status, 'departed_to_pickup');
  assert.equal(snapshot.trips[0].vehicleId, 'vehicle-1');
});

test('HTTP driver service uses the DriverTrip status when the order stage is stale', async () => {
  const activeVehicle = {
    ...vehicle,
    activeShift: { id: shift.id, startedAt: shift.startedAt },
    status: 'in_use',
  };
  const transport = new FakeTransport(({ path }) => {
    if (path === '/api/v1/me') return currentUser;
    if (path === '/api/v1/vehicles') return [activeVehicle];
    if (path === '/api/v1/shifts/current') return shift;
    if (path === '/api/v1/shifts/my/last-completed') return null;
    if (path === '/api/v1/orders') {
      return [{
        ...driverOrder,
        driverTrip: { id: 'trip-1', status: 'assigned', version: 7 },
        tripStage: 'departed_to_pickup',
      }];
    }
    throw new Error(`Unexpected request: ${path}`);
  });
  const service = new HttpMobileDriverService(transport, deviceIdentity);

  const snapshot = await service.getBootstrapState();

  assert.equal(snapshot.trips[0].status, 'assigned');
});

test('HTTP driver service treats a planned not_started trip as assigned', async () => {
  const activeVehicle = {
    ...vehicle,
    activeShift: { id: shift.id, startedAt: shift.startedAt },
    status: 'in_use',
  };
  const transport = new FakeTransport(({ path }) => {
    if (path === '/api/v1/me') return currentUser;
    if (path === '/api/v1/vehicles') return [activeVehicle];
    if (path === '/api/v1/shifts/current') return shift;
    if (path === '/api/v1/shifts/my/last-completed') return null;
    if (path === '/api/v1/orders') {
      return [{ ...driverOrder, priority: 'planned', tripStage: 'not_started', workflowStatus: 'assigned' }];
    }
    throw new Error(`Unexpected request: ${path}`);
  });

  const snapshot = await new HttpMobileDriverService(
    transport,
    deviceIdentity,
  ).getBootstrapState();

  assert.equal(snapshot.trips[0]?.status, 'assigned');
});

test('HTTP driver service drops a cancelled urgent assignment on the next poll', async () => {
  const activeVehicle = {
    ...vehicle,
    activeShift: { id: shift.id, startedAt: shift.startedAt },
    status: 'in_use',
  };
  let cancelled = false;
  const transport = new FakeTransport(({ path }) => {
    if (path === '/api/v1/me') return currentUser;
    if (path === '/api/v1/vehicles') return [activeVehicle];
    if (path === '/api/v1/shifts/current') return shift;
    if (path === '/api/v1/shifts/my/last-completed') return null;
    if (path === '/api/v1/orders') {
      return cancelled
        ? [{ ...driverOrder, activeAssignment: null, tripStage: 'rejected', workflowStatus: 'queue' }]
        : [driverOrder];
    }
    throw new Error(`Unexpected request: ${path}`);
  });
  const service = new HttpMobileDriverService(transport, deviceIdentity);

  const first = await service.getBootstrapState();
  cancelled = true;
  const second = await service.getBootstrapState();

  assert.equal(first.trips.length, 1);
  assert.equal(second.trips.length, 0);
});

test('HTTP driver service ignores stale vehicle assignment after the active shift ended', async () => {
  const transport = new FakeTransport(({ path }) => {
    if (path === '/api/v1/me') return currentUser;
    if (path === '/api/v1/vehicles') return [vehicle];
    if (path === '/api/v1/shifts/current') return null;
    if (path === '/api/v1/shifts/my/last-completed') return null;
    throw new Error(`Unexpected request: ${path}`);
  });
  const service = new HttpMobileDriverService(transport, deviceIdentity);

  const snapshot = await service.getBootstrapState();

  assert.equal(
    snapshot.users.find((user) => user.id === 'driver-1')?.lastVehicleId,
    null,
  );
  assert.equal(snapshot.vehicles[0]?.assignedDriverId, null);
});

test('HTTP driver service offers the vehicle from the last completed shift for re-acceptance', async () => {
  const completedShift = {
    ...shift,
    endedAt: '2026-07-27T12:00:00.000Z',
    status: 'completed',
    version: 3,
  };
  const transport = new FakeTransport(({ path }) => {
    if (path === '/api/v1/me') return currentUser;
    if (path === '/api/v1/vehicles') return [vehicle];
    if (path === '/api/v1/shifts/current') return null;
    if (path === '/api/v1/shifts/my/last-completed') return completedShift;
    throw new Error(`Unexpected request: ${path}`);
  });
  const service = new HttpMobileDriverService(transport, deviceIdentity);

  const snapshot = await service.getBootstrapState();

  assert.equal(
    snapshot.users.find((user) => user.id === 'driver-1')?.lastVehicleId,
    'vehicle-1',
  );
  assert.equal(
    snapshot.shifts.find((item) => item.id === completedShift.id)?.status,
    'completed',
  );
});

test('HTTP driver service registers the stable device and starts a shift with the latest Vehicle version', async () => {
  const transport = new FakeTransport((request) => {
    if (request.path === '/api/v1/devices/register') {
      return { id: 'device-1', installationId: 'installation-1', platform: 'ios' };
    }
    if (request.path === '/api/v1/vehicles/vehicle-1') return vehicle;
    if (request.path === '/api/v1/shifts/start') return { shift, vehicle, plan: [] };
    throw new Error(`Unexpected request: ${request.path}`);
  });
  const service = new HttpMobileDriverService(transport, deviceIdentity);

  const result = await service.startShift('vehicle-1');

  assert.equal(result.id, 'shift-1');
  const startRequest = transport.requests.find(
    (request) => request.path === '/api/v1/shifts/start',
  );
  assert.deepEqual(startRequest.body, {
    confirmPhysicalKeys: true,
    deviceId: 'device-1',
    expectedVehicleVersion: 3,
    vehicleId: 'vehicle-1',
  });
  assert.equal(startRequest.authenticated, true);
  assert.match(startRequest.idempotencyKey, /^mobile-driver-start-shift-/);
  assert.deepEqual(
    transport.requests.find((request) => request.path === '/api/v1/devices/register').body,
    {
      appVersion: '1.0.0',
      buildNumber: '1',
      installationId: 'installation-1',
      platform: 'ios',
    },
  );
});

test('HTTP driver service starts a shift with the device returned by login, without waiting for push registration', async () => {
  const transport = new FakeTransport((request) => {
    if (request.path === '/api/v1/vehicles/vehicle-1') return vehicle;
    if (request.path === '/api/v1/shifts/start') return { shift, vehicle, plan: [] };
    throw new Error(`Unexpected request: ${request.path}`);
  });
  const sessionStorage = {
    async load() {
      return { registeredDeviceId: 'device-from-login' };
    },
  };
  const service = new HttpMobileDriverService(
    transport,
    deviceIdentity,
    null,
    sessionStorage,
  );

  await service.startShift('vehicle-1');

  assert.equal(
    transport.requests.some((request) => request.path === '/api/v1/devices/register'),
    false,
  );
  assert.equal(
    transport.requests.find((request) => request.path === '/api/v1/shifts/start')?.body.deviceId,
    'device-from-login',
  );
});

test('HTTP driver service ends a shift using the current server version', async () => {
  const completedShift = {
    ...shift,
    endedAt: '2026-07-27T12:00:00.000Z',
    status: 'completed',
    version: 3,
  };
  const transport = new FakeTransport((request) => {
    if (request.path === '/api/v1/shifts/shift-1') return shift;
    if (request.path === '/api/v1/shifts/shift-1/end') return completedShift;
    throw new Error(`Unexpected request: ${request.path}`);
  });
  const service = new HttpMobileDriverService(transport, deviceIdentity);

  const result = await service.endShift('shift-1');

  assert.equal(result.status, 'completed');
  assert.equal(result.endReason, 'driver_finished');
  const endRequest = transport.requests[1];
  assert.deepEqual(endRequest.body, { expectedShiftVersion: 2 });
  assert.match(endRequest.idempotencyKey, /^mobile-driver-end-shift-/);
});

test('HTTP driver service ends a shift and logs out through one atomic backend command', async () => {
  const completedShift = {
    ...shift,
    endedAt: '2026-07-27T12:00:00.000Z',
    status: 'completed',
    version: 3,
  };
  const transport = new FakeTransport((request) => {
    if (request.path === '/api/v1/shifts/shift-1') return shift;
    if (request.path === '/api/v1/shifts/current/end-and-logout') {
      return {
        activeShiftPreserved: false,
        loggedOut: true,
        shift: completedShift,
        vehicle: { ...vehicle, activeShift: null, assignedDriver: null, status: 'available' },
      };
    }
    throw new Error(`Unexpected request: ${request.path}`);
  });
  const service = new HttpMobileDriverService(transport, deviceIdentity);

  const result = await service.endShiftAndLogout('shift-1');

  assert.equal(result.status, 'completed');
  assert.deepEqual(transport.requests[1].body, {
    expectedShiftId: 'shift-1',
    expectedShiftVersion: 2,
  });
  assert.equal(
    transport.requests[1].path,
    '/api/v1/shifts/current/end-and-logout',
  );
  assert.match(
    transport.requests[1].idempotencyKey,
    /^mobile-driver-end-shift-and-logout-/,
  );
});

test('HTTP urgent board problem uses the DriverTrip command and its version', async () => {
  const activeVehicle = {
    ...vehicle,
    activeShift: { id: shift.id, startedAt: shift.startedAt },
    status: 'in_use',
  };
  const transport = new FakeTransport((request) => {
    if (request.path === '/api/v1/me') return currentUser;
    if (request.path === '/api/v1/vehicles') return [activeVehicle];
    if (request.path === '/api/v1/shifts/current') return shift;
    if (request.path === '/api/v1/shifts/my/last-completed') return null;
    if (request.path === '/api/v1/orders') return [driverOrder];
    if (request.path === '/api/v1/driver/trips/trip-1/vehicle-problem') {
      return { driverTrip: { id: 'trip-1', status: 'rejected', version: 8 }, order: {} };
    }
    throw new Error(`Unexpected request: ${request.path}`);
  });
  const service = new HttpMobileDriverService(transport, deviceIdentity);

  await service.getBootstrapState();
  const result = await service.reportUrgentTripVehicleProblem(
    'trip-1',
    'accident',
    'ДТП',
  );

  const command = transport.requests.at(-1);
  assert.equal(command.path, '/api/v1/driver/trips/trip-1/vehicle-problem');
  assert.deepEqual(command.body, {
    comment: 'ДТП',
    expectedVersion: 7,
    reasonCode: 'accident',
  });
  assert.match(command.idempotencyKey, /^mobile-driver-urgent-trip-vehicle-problem-/);
  assert.equal(result.status, 'completed');
  assert.equal(result.endReason, 'breakdown');
});

test('HTTP driver service reports a breakdown through the Vehicle command', async () => {
  const brokenShift = {
    ...shift,
    endedAt: '2026-07-27T12:00:00.000Z',
    status: 'breakdown',
    version: 3,
  };
  let shiftReads = 0;
  const transport = new FakeTransport((request) => {
    if (request.path === '/api/v1/shifts/shift-1') {
      shiftReads += 1;
      return shiftReads === 1 ? shift : brokenShift;
    }
    if (request.path === '/api/v1/vehicles/vehicle-1') return vehicle;
    if (request.path === '/api/v1/vehicles/vehicle-1/breakdown') {
      return {
        affectedOrderIds: [],
        reassignedOrderIds: [],
        shiftId: 'shift-1',
        shiftStatus: 'completed',
        vehicleOperationalStatus: 'repair',
        vehicle: { ...vehicle, status: 'maintenance' },
      };
    }
    throw new Error(`Unexpected request: ${request.path}`);
  });
  const service = new HttpMobileDriverService(transport, deviceIdentity);

  const result = await service.reportBreakdown('shift-1', 'wheel', '');

  assert.equal(result.status, 'completed');
  assert.deepEqual(transport.requests[2].body, {
    comment: 'Колесо',
    expectedVersion: 3,
    reasonCode: 'wheel',
  });
  assert.equal(
    transport.requests[2].path,
    '/api/v1/vehicles/vehicle-1/breakdown',
  );
  assert.match(
    transport.requests[2].idempotencyKey,
    /^mobile-driver-report-breakdown-/,
  );
});

test('HTTP driver service reconciles a malformed breakdown response without sending a second command', async () => {
  const brokenShift = {
    ...shift,
    endedAt: '2026-07-27T12:00:00.000Z',
    status: 'breakdown',
    version: 3,
  };
  let shiftReads = 0;
  let vehicleReads = 0;
  let breakdownCommands = 0;
  const transport = new FakeTransport((request) => {
    if (request.path === '/api/v1/shifts/shift-1') {
      shiftReads += 1;
      return shiftReads === 1 ? shift : brokenShift;
    }
    if (request.path === '/api/v1/vehicles/vehicle-1') {
      vehicleReads += 1;
      return vehicleReads === 1
        ? vehicle
        : { ...vehicle, activeShift: null, status: 'maintenance', version: 4 };
    }
    if (request.path === '/api/v1/vehicles/vehicle-1/breakdown') {
      breakdownCommands += 1;
      return { shift: { id: 'shift-1', status: 'breakdown' } };
    }
    if (request.path === '/api/v1/shifts/current') return null;
    throw new Error(`Unexpected request: ${request.path}`);
  });
  const service = new HttpMobileDriverService(transport, deviceIdentity);

  const result = await service.reportBreakdown('shift-1', 'accident');

  assert.equal(result.status, 'completed');
  assert.equal(result.endReason, 'breakdown');
  assert.equal(breakdownCommands, 1);
  assert.equal(
    transport.requests.filter(
      (request) => request.path === '/api/v1/vehicles/vehicle-1/breakdown',
    ).length,
    1,
  );
  assert.deepEqual(transport.requests[2].body, {
    comment: 'ДТП',
    expectedVersion: 3,
    reasonCode: 'accident',
  });
});

test('HTTP driver service reconciles a timeout after a breakdown command only when server state confirms success', async () => {
  const brokenShift = {
    ...shift,
    endedAt: '2026-07-27T12:00:00.000Z',
    status: 'breakdown',
    version: 3,
  };
  let shiftReads = 0;
  let vehicleReads = 0;
  let breakdownCommands = 0;
  const transport = new FakeTransport((request) => {
    if (request.path === '/api/v1/shifts/shift-1') {
      shiftReads += 1;
      return shiftReads === 1 ? shift : brokenShift;
    }
    if (request.path === '/api/v1/vehicles/vehicle-1') {
      vehicleReads += 1;
      return vehicleReads === 1
        ? vehicle
        : { ...vehicle, activeShift: null, status: 'maintenance', version: 4 };
    }
    if (request.path === '/api/v1/vehicles/vehicle-1/breakdown') {
      breakdownCommands += 1;
      throw new ApiError({
        code: 'REQUEST_TIMEOUT',
        kind: 'timeout',
        message: 'Timed out after sending the command.',
      });
    }
    if (request.path === '/api/v1/shifts/current') return null;
    throw new Error(`Unexpected request: ${request.path}`);
  });
  const service = new HttpMobileDriverService(transport, deviceIdentity);

  const result = await service.reportBreakdown('shift-1', 'engine');

  assert.equal(result.endReason, 'breakdown');
  assert.equal(breakdownCommands, 1);
});

test('HTTP driver service keeps a genuinely unresolved malformed breakdown response as an error', async () => {
  const transport = new FakeTransport((request) => {
    if (request.path === '/api/v1/shifts/shift-1') return shift;
    if (request.path === '/api/v1/vehicles/vehicle-1') return vehicle;
    if (request.path === '/api/v1/vehicles/vehicle-1/breakdown') {
      return { shift: { id: 'shift-1', status: 'breakdown' } };
    }
    if (request.path === '/api/v1/shifts/current') return shift;
    throw new Error(`Unexpected request: ${request.path}`);
  });
  const service = new HttpMobileDriverService(transport, deviceIdentity);

  await assert.rejects(service.reportBreakdown('shift-1', 'engine'), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'DRIVER_RESPONSE_INVALID');
    return true;
  });
});

test('HTTP driver service sends versioned, idempotent driver order commands', async () => {
  const activeVehicle = {
    ...vehicle,
    activeShift: { id: shift.id, startedAt: shift.startedAt },
    status: 'in_use',
  };
  const transport = new FakeTransport(({ path }) => {
    if (path === '/api/v1/me') return currentUser;
    if (path === '/api/v1/vehicles') return [activeVehicle];
    if (path === '/api/v1/shifts/current') return shift;
    if (path === '/api/v1/shifts/my/last-completed') return null;
    if (path === '/api/v1/orders') return [driverOrder];
    if (path === '/api/v1/driver/trips/trip-1/accept') {
      return {
        driverTrip: { id: 'trip-1', version: 8 },
        order: {
          ...driverOrder,
          driverTrip: { id: 'trip-1', version: 8 },
          tripStage: 'assigned',
          version: 5,
          workflowStatus: 'assigned',
        },
      };
    }
    if (path === '/api/v1/driver/trips/trip-1/transition') {
      return {
        driverTrip: { id: 'trip-1', version: 9 },
        order: {
          ...driverOrder,
          driverTrip: { id: 'trip-1', version: 9 },
          tripStage: 'departed_to_pickup',
          version: 6,
          workflowStatus: 'departed_to_pickup',
        },
      };
    }
    throw new Error(`Unexpected request: ${path}`);
  });
  const service = new HttpMobileDriverService(transport, deviceIdentity);

  await service.getBootstrapState();
  const accepted = await service.acceptUrgentTrip('trip-1');
  const advanced = await service.advanceTrip('trip-1');

  assert.equal(accepted.status, 'assigned');
  assert.equal(advanced.status, 'departed_to_pickup');
  const acceptRequest = transport.requests.find(
    (request) => request.path === '/api/v1/driver/trips/trip-1/accept',
  );
  assert.deepEqual(acceptRequest.body, { expectedVersion: 7 });
  assert.match(acceptRequest.idempotencyKey, /^mobile-driver-accept-trip-/);
  const transitionRequest = transport.requests.find(
    (request) => request.path === '/api/v1/driver/trips/trip-1/transition',
  );
  assert.equal(transitionRequest.body.expectedVersion, 8);
  assert.equal(transitionRequest.body.stage, 'departed_to_pickup');
  assert.match(transitionRequest.body.occurredAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.match(transitionRequest.idempotencyKey, /^mobile-driver-advance-trip-/);
});

test('HTTP driver service retries a transition with the new trip created by reassignment', async () => {
  const activeVehicle = {
    ...vehicle,
    activeShift: { id: shift.id, startedAt: shift.startedAt },
    status: 'in_use',
  };
  const originalOrder = {
    ...driverOrder,
    activeAssignment: {
      confirmationExpiresAt: null,
      id: 'assignment-1',
      status: 'scheduled',
      vehicleId: 'vehicle-1',
    },
    driverTrip: { id: 'trip-superseded', version: 7 },
    priority: 'planned',
    tripStage: 'assigned',
    workflowStatus: 'assigned',
  };
  const reassignedOrder = {
    ...originalOrder,
    activeAssignment: { ...originalOrder.activeAssignment, id: 'assignment-2' },
    driverTrip: { id: 'trip-reassigned', version: 1 },
    version: 5,
  };
  let ordersReadCount = 0;
  const transport = new FakeTransport(({ path }) => {
    if (path === '/api/v1/me') return currentUser;
    if (path === '/api/v1/vehicles') return [activeVehicle];
    if (path === '/api/v1/shifts/current') return shift;
    if (path === '/api/v1/shifts/my/last-completed') return null;
    if (path === '/api/v1/orders') {
      ordersReadCount += 1;
      return [ordersReadCount === 1 ? originalOrder : reassignedOrder];
    }
    if (path === '/api/v1/driver/trips/trip-superseded/transition') {
      throw new ApiError({
        code: 'DRIVER_TRIP_CLOSED',
        kind: 'conflict',
        message: 'Попередній рейс уже закрито після переназначення.',
        status: 409,
      });
    }
    if (path === '/api/v1/driver/trips/trip-reassigned/transition') {
      return {
        driverTrip: { id: 'trip-reassigned', version: 2 },
        order: {
          ...reassignedOrder,
          driverTrip: { id: 'trip-reassigned', version: 2 },
          tripStage: 'departed_to_pickup',
          version: 6,
          workflowStatus: 'departed_to_pickup',
        },
      };
    }
    throw new Error(`Unexpected request: ${path}`);
  });
  const service = new HttpMobileDriverService(transport, deviceIdentity);

  await service.getBootstrapState();
  const advanced = await service.advanceTrip('trip-superseded');

  assert.equal(advanced.id, 'trip-reassigned');
  assert.equal(advanced.status, 'departed_to_pickup');
  assert.deepEqual(
    transport.requests
      .filter((request) => request.path.includes('/transition'))
      .map((request) => request.path),
    [
      '/api/v1/driver/trips/trip-superseded/transition',
      '/api/v1/driver/trips/trip-reassigned/transition',
    ],
  );
});

test('HTTP driver service maps urgent rejection reasons to the current server contract', async () => {
  const activeVehicle = {
    ...vehicle,
    activeShift: { id: shift.id, startedAt: shift.startedAt },
    status: 'in_use',
  };
  const transport = new FakeTransport(({ path }) => {
    if (path === '/api/v1/me') return currentUser;
    if (path === '/api/v1/vehicles') return [activeVehicle];
    if (path === '/api/v1/shifts/current') return shift;
    if (path === '/api/v1/shifts/my/last-completed') return null;
    if (path === '/api/v1/orders') return [driverOrder];
    if (path === '/api/v1/driver/trips/trip-1/reject') {
      return {
        attentionReasons: [],
        id: 'order-1',
        publicNumber: 'PF-2026-000001',
        status: 'waiting_logist',
        tripStage: 'rejected',
        version: 5,
        workflowStatus: 'queue',
      };
    }
    throw new Error(`Unexpected request: ${path}`);
  });
  const service = new HttpMobileDriverService(transport, deviceIdentity);

  await service.getBootstrapState();
  const result = await service.rejectUrgentTrip(
    'trip-1',
    'order_conditions_mismatch',
    'Потрібен інший клас.',
  );

  assert.equal(result.status, 'rejected');
  const request = transport.requests.find(
    (item) => item.path === '/api/v1/driver/trips/trip-1/reject',
  );
  assert.deepEqual(request.body, {
    comment: 'Умови замовлення не підходять. Потрібен інший клас.',
    expectedVersion: 7,
    reason: 'order_conditions_mismatch',
  });
});

test('HTTP driver service restores missing DriverTrip identity after a fresh login', async () => {
  const activeVehicle = {
    ...vehicle,
    activeShift: { id: shift.id, startedAt: shift.startedAt },
    status: 'in_use',
  };
  const transport = new FakeTransport(({ path }) => {
    if (path === '/api/v1/me') return currentUser;
    if (path === '/api/v1/vehicles') return [activeVehicle];
    if (path === '/api/v1/shifts/current') return shift;
    if (path === '/api/v1/shifts/my/last-completed') return null;
    if (path === '/api/v1/orders') {
      const { driverTrip: _driverTrip, ...orderWithoutTripIdentity } = driverOrder;
      return [orderWithoutTripIdentity];
    }
    if (path === '/api/v1/orders/order-1') {
      return {
        ...driverOrder,
        driverTrip: { id: 'trip-1', version: 7 },
        tripStage: 'departed_to_pickup',
        workflowStatus: 'departed_to_pickup',
      };
    }
    if (path === '/api/v1/driver/trips/trip-1/transition') {
      return {
        driverTrip: { id: 'trip-1', version: 8 },
        order: {
          ...driverOrder,
          driverTrip: { id: 'trip-1', version: 8 },
          tripStage: 'arrived_pickup',
          workflowStatus: 'arrived_pickup',
        },
      };
    }
    throw new Error(`Unexpected request: ${path}`);
  });
  const service = new HttpMobileDriverService(transport, deviceIdentity);

  const snapshot = await service.getBootstrapState();
  const advanced = await service.advanceTrip('trip-1');

  assert.equal(snapshot.trips[0]?.id, 'trip-1');
  assert.equal(advanced.status, 'arrived_pickup');
  assert.ok(
    transport.requests.some((request) => request.path === '/api/v1/orders/order-1'),
  );
  assert.equal(
    transport.requests.some(
      (request) => request.path === '/api/v1/driver/trips/order-1/transition',
    ),
    false,
  );
});

test('HTTP bootstrap exposes canonical resource versions for command event reconciliation without extra requests', async () => {
  const transport = new FakeTransport(({ path }) => {
    if (path === '/api/v1/me') return currentUser;
    if (path === '/api/v1/vehicles') return [vehicle];
    if (path === '/api/v1/shifts/current') return shift;
    if (path === '/api/v1/shifts/my/last-completed') return null;
    if (path === '/api/v1/orders') return [driverOrder];
    throw new Error(`Unexpected request: ${path}`);
  });
  const service = new HttpMobileDriverService(transport, deviceIdentity);
  const snapshot = await service.getBootstrapState();
  const versions = new Map(service.getBootstrapResourceVersions(snapshot).map(item => [`${item.kind}:${item.id}`, item.version]));
  assert.equal(versions.get(`order:${driverOrder.id}`), driverOrder.version);
  assert.equal(versions.get(`driver_trip:${driverOrder.driverTrip.id}`), driverOrder.driverTrip.version);
  assert.equal(versions.get(`shift:${shift.id}`), shift.version);
  assert.equal(versions.get(`vehicle:${vehicle.id}`), vehicle.version);
  assert.equal(versions.get(`user:${currentUser.id}`), currentUser.version);
  assert.equal(transport.requests.length, 5);
  assert.deepEqual(service.getBootstrapResourceVersions({ ...snapshot }), []);
});

function createPlanRefreshHarness() {
  let orders = [driverOrder];
  let currentShift = shift;
  const transport = new FakeTransport(({ path }) => {
    if (path === '/api/v1/me') return currentUser;
    if (path === '/api/v1/vehicles') return [vehicle];
    if (path === '/api/v1/shifts/current') return currentShift;
    if (path === '/api/v1/shifts/my/last-completed') return null;
    if (path === '/api/v1/orders') return orders;
    if (path.endsWith('/accept')) return { order: { ...orders[0], workflowStatus: 'assigned' }, driverTrip: orders[0].driverTrip };
    throw new Error(`Unexpected request: ${path}`);
  });
  return {
    transport,
    service: new HttpMobileDriverService(transport, deviceIdentity),
    setOrders(value) { orders = value; },
    setShift(value) { currentShift = value; },
  };
}

test('realtime plan refresh reads orders once and reuses users, vehicles and shifts', async () => {
  const h = createPlanRefreshHarness();
  const before = await h.service.getBootstrapState();
  h.transport.requests.length = 0;
  h.setOrders([{ ...driverOrder, version: driverOrder.version + 1, dispatcherComment: 'Realtime change' }]);
  const after = await h.service.refreshOrderSnapshot(before);
  assert.deepEqual(h.transport.requests.map(item => item.path), ['/api/v1/orders']);
  assert.equal(after.users, before.users);
  assert.equal(after.vehicles, before.vehicles);
  assert.equal(after.shifts, before.shifts);
  assert.equal(after.trips[0].dispatcherComment, 'Realtime change');
  const versions = h.service.getBootstrapResourceVersions(after);
  assert.equal(versions.find(item => item.kind === 'order').version, driverOrder.version + 1);
  assert.equal(versions.find(item => item.kind === 'shift').version, shift.version);
});

test('plan refresh discovers new assignments and removes orders no longer assigned to the active board', async () => {
  const h = createPlanRefreshHarness();
  const before = await h.service.getBootstrapState();
  h.setOrders([{ ...driverOrder, id: 'new-order', driverTrip: { id: 'new-trip', version: 1 } }]);
  const assigned = await h.service.refreshOrderSnapshot(before);
  assert.deepEqual(assigned.trips.map(item => item.id), ['new-trip']);
  assert.equal(h.service.getBootstrapResourceVersions(assigned).some(item => item.kind === 'order' && item.id === driverOrder.id), false);
  h.setOrders([]);
  const removed = await h.service.refreshOrderSnapshot(assigned);
  assert.deepEqual(removed.trips, []);
});

test('mutations after plan refresh use the new canonical trip version', async () => {
  const h = createPlanRefreshHarness();
  const before = await h.service.getBootstrapState();
  const nextVersion = driverOrder.driverTrip.version + 1;
  h.setOrders([{ ...driverOrder, driverTrip: { ...driverOrder.driverTrip, version: nextVersion } }]);
  await h.service.refreshOrderSnapshot(before);
  await h.service.acceptUrgentTrip(driverOrder.driverTrip.id);
  assert.equal(h.transport.requests.at(-1).body.expectedVersion, nextVersion);
});

test('without a current shift the adapter requests full recovery instead of reusing a stale plan', async () => {
  const h = createPlanRefreshHarness();
  h.setShift(null);
  const before = await h.service.getBootstrapState();
  h.transport.requests.length = 0;
  assert.equal(await h.service.refreshOrderSnapshot(before), null);
  assert.equal(h.transport.requests.length, 0);
});

test('failed plan reads do not erase a usable snapshot or turn into a successful empty plan', async () => {
  const h = createPlanRefreshHarness();
  const before = await h.service.getBootstrapState();
  h.setOrders(null);
  await assert.rejects(h.service.refreshOrderSnapshot(before));
  assert.equal(before.trips.length, 1);
  assert.equal(before.trips[0].id, driverOrder.driverTrip.id);
});

test('a plan read started before a shift change cannot publish its old trips afterward', async () => {
  let currentShift = shift;
  let deferredOrders = null;
  const transport = new FakeTransport(({ path }) => {
    if (path === '/api/v1/me') return currentUser;
    if (path === '/api/v1/vehicles') return [vehicle];
    if (path === '/api/v1/shifts/current') return currentShift;
    if (path === '/api/v1/shifts/my/last-completed') return null;
    if (path === '/api/v1/orders') return deferredOrders ?? [driverOrder];
    throw new Error(`Unexpected request: ${path}`);
  });
  const service = new HttpMobileDriverService(transport, deviceIdentity);
  const before = await service.getBootstrapState();
  let resolve;
  deferredOrders = new Promise(done => { resolve = done; });
  const pending = service.refreshOrderSnapshot(before);
  currentShift = null;
  const fresh = await service.getBootstrapState();
  resolve([driverOrder]);
  await assert.rejects(pending, /shift changed/);
  assert.deepEqual(fresh.trips, []);
});
