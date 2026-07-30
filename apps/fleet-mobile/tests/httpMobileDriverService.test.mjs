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
      '/api/v1/shifts/current',
      '/api/v1/shifts/my/last-completed',
      '/api/v1/vehicles',
    ].sort(),
  );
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

test('HTTP driver service reports a breakdown through the Vehicle command', async () => {
  const brokenShift = {
    ...shift,
    endedAt: '2026-07-27T12:00:00.000Z',
    status: 'breakdown',
    version: 3,
  };
  const transport = new FakeTransport((request) => {
    if (request.path === '/api/v1/shifts/shift-1') return shift;
    if (request.path === '/api/v1/vehicles/vehicle-1') return vehicle;
    if (request.path === '/api/v1/vehicles/vehicle-1/breakdown') {
      return {
        reassignedOrderIds: [],
        shift: brokenShift,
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
    reasonCode: 'tire',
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

test('HTTP driver service does not silently keep mock order commands in HTTP mode', async () => {
  const service = new HttpMobileDriverService(
    new FakeTransport(() => null),
    deviceIdentity,
  );

  await assert.rejects(service.advanceTrip('order-1'), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'DRIVER_ORDERS_HTTP_NOT_CONNECTED');
    return true;
  });
});
