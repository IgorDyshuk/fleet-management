import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError } from '@project-fleet/api-client';

import { HttpAdminUsersService } from '../src/services/admin/httpAdminUsersService.ts';

const worker = {
  accountStatus: 'active',
  createdAt: '2026-07-23T08:00:00.000Z',
  email: 'driver@fleet.local',
  firstName: 'Іван',
  fullName: 'Іван Петренко',
  id: 'worker-1',
  isActive: true,
  lastName: 'Петренко',
  mustChangePassword: false,
  phone: '+380671112233',
  profileCompleted: true,
  role: 'driver',
  systemStatus: 'on_shift',
  updatedAt: '2026-07-23T08:00:00.000Z',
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

test('HTTP admin users adapter sends server-side search, role and status filters', async () => {
  const transport = new FakeTransport([[worker]]);
  const service = new HttpAdminUsersService(transport);

  const users = await service.listUsers({
    query: '  Іван  ',
    role: 'driver',
    status: 'active',
  });

  assert.deepEqual(transport.requests[0], {
    authenticated: true,
    method: 'GET',
    path: '/api/v1/users',
    query: {
      isActive: true,
      limit: 100,
      mustChangePassword: false,
      role: 'driver',
      search: 'Іван',
    },
  });
  assert.deepEqual(users, [
    {
      avatarUrl: null,
      email: 'driver@fleet.local',
      fullName: 'Іван Петренко',
      id: 'worker-1',
      mustChangePassword: false,
      phone: '+380671112233',
      role: 'driver',
      status: 'on_shift',
      version: 3,
    },
  ]);
});

test('HTTP admin users adapter maps detail activity and treats a hidden worker as not found', async () => {
  const transport = new FakeTransport([
    {
      ...worker,
      activeShift: {
        id: 'shift-1',
        number: 42,
        startedAt: '2026-07-23T08:30:00.000Z',
        vehicleId: 'vehicle-1',
      },
      activity: [
        {
          description: 'Користувача створено адміністратором',
          details: {},
          id: 'activity-1',
          occurredAt: '2026-07-23T08:00:00.000Z',
          tone: 'neutral',
          type: 'USER_CREATED',
        },
      ],
      activityMeta: { hasMore: false, nextCursor: null },
    },
    new ApiError({ kind: 'not_found', code: 'USER_NOT_FOUND', status: 404 }),
  ]);
  const service = new HttpAdminUsersService(transport);

  const detail = await service.getUserById('worker 1');
  const missing = await service.getUserById('hidden-admin');

  assert.equal(transport.requests[0].path, '/api/v1/users/worker%201');
  assert.equal(detail?.accountStatus, 'active');
  assert.equal(detail?.systemStatus, 'on_shift');
  assert.deepEqual(detail?.activeShift, {
    id: 'shift-1',
    number: 42,
    startedAt: '2026-07-23T08:30:00.000Z',
  });
  assert.equal(detail?.activity[0].tone, 'info');
  assert.equal(missing, null);
});

test('HTTP admin users adapter reconciles a successful partial PATCH response through current worker detail', async () => {
  const patchedWorker = {
    ...worker,
    role: 'logist',
    version: 4,
  };
  const currentDetail = {
    ...patchedWorker,
    activeShift: null,
    activity: [],
    activityMeta: { hasMore: false, nextCursor: null },
  };
  const transport = new FakeTransport([patchedWorker, currentDetail]);
  const service = new HttpAdminUsersService(transport);

  const updated = await service.updateUserRole('worker-1', 'logist', 3);

  assert.equal(updated.role, 'logist');
  assert.equal(updated.version, 4);
  assert.equal(transport.requests.length, 2);
  assert.deepEqual(transport.requests[0].body, {
    expectedVersion: 3,
    role: 'logist',
  });
  assert.match(transport.requests[0].idempotencyKey, /^mobile-admin-/);
  assert.deepEqual(transport.requests[1], {
    authenticated: true,
    method: 'GET',
    path: '/api/v1/users/worker-1',
  });
});

test('HTTP admin users adapter creates workers and gives every command an idempotency key', async () => {
  const transport = new FakeTransport([
    {
      initialCredentials: {
        expiresAt: '2026-07-24T08:00:00.000Z',
        login: '+380671112233',
        temporaryPassword: 'temporary-secret',
      },
      user: worker,
    },
    {
      ...worker,
      role: 'logist',
      version: 4,
    },
    {
      ...worker,
      activeShift: null,
      activity: [],
      activityMeta: { hasMore: false, nextCursor: null },
      role: 'logist',
      version: 4,
    },
  ]);
  const service = new HttpAdminUsersService(transport);

  const created = await service.createUser({
    email: null,
    fullName: 'Іван Петренко',
    phone: '+380671112233',
    role: 'driver',
  });
  const updated = await service.updateUserRole('worker-1', 'logist', 3);

  assert.equal(service.isReadOnly, false);
  assert.equal(created.temporaryPassword, 'temporary-secret');
  assert.equal(created.user.fullName, 'Іван Петренко');
  assert.deepEqual(transport.requests[0].body, {
    email: null,
    firstName: 'Іван',
    lastName: 'Петренко',
    phone: '+380671112233',
    role: 'driver',
  });
  assert.equal(transport.requests[0].method, 'POST');
  assert.match(transport.requests[0].idempotencyKey, /^mobile-admin-/);
  assert.deepEqual(transport.requests[1].body, {
    expectedVersion: 3,
    role: 'logist',
  });
  assert.equal(transport.requests[1].method, 'PATCH');
  assert.match(transport.requests[1].idempotencyKey, /^mobile-admin-/);
  assert.equal(updated.role, 'logist');
  assert.equal(updated.version, 4);
  assert.equal(transport.requests[2].method, 'GET');
});

test('HTTP admin users adapter reconciles edited identity data without a second PATCH', async () => {
  const patchedWorker = {
    ...worker,
    email: 'oleg@fleet.ua',
    fullName: 'Олег Петренко',
    phone: '+380501112233',
    version: 5,
  };
  const transport = new FakeTransport([
    patchedWorker,
    {
      ...patchedWorker,
      activeShift: null,
      activity: [],
      activityMeta: { hasMore: false, nextCursor: null },
    },
  ]);
  const service = new HttpAdminUsersService(transport);

  const updated = await service.updateUserData('worker-1', {
    email: 'oleg@fleet.ua',
    expectedVersion: 4,
    fullName: 'Олег Петренко',
    phone: '+380501112233',
  });

  assert.equal(updated.fullName, 'Олег Петренко');
  assert.equal(updated.phone, '+380501112233');
  assert.equal(updated.email, 'oleg@fleet.ua');
  assert.equal(updated.version, 5);
  assert.equal(transport.requests.length, 2);
  assert.equal(transport.requests[0].method, 'PATCH');
  assert.equal(transport.requests[1].method, 'GET');
});

test('HTTP admin users adapter resets access, changes account state and manages sessions safely', async () => {
  const detail = {
    ...worker,
    activeShift: null,
    activity: [],
    activityMeta: { hasMore: false, nextCursor: null },
  };
  const transport = new FakeTransport([
    {
      expiresAt: '2026-07-24T08:00:00.000Z',
      sessionsRevoked: 2,
      temporaryPassword: 'one-time-password',
      userId: 'worker-1',
    },
    detail,
    { activeShiftId: null, sessionsRevoked: 1, user: worker },
    { activeShiftId: null, sessionsRevoked: 1, user: worker },
    [
      {
        createdAt: '2026-07-23T08:00:00.000Z',
        device: { appVersion: '1.0.0', id: 'device-1', installationId: 'install-1', platform: 'ios' },
        expiresAt: '2026-08-23T08:00:00.000Z',
        id: 'session-1',
        lastUsedAt: '2026-07-23T10:00:00.000Z',
        status: 'active',
      },
    ],
    { revoked: true, sessionId: 'session-1', sessionsRevoked: 1, userId: 'worker-1' },
    { revoked: true, sessionsRevoked: 3, userId: 'worker-1' },
  ]);
  const service = new HttpAdminUsersService(transport);

  const reset = await service.resetPassword('worker-1');
  await service.activateUser('worker-1', 3);
  await service.deactivateUser('worker-1', 4);
  const sessions = await service.listUserSessions('worker-1');
  await service.revokeUserSession('worker-1', 'session-1');
  await service.revokeAllUserSessions('worker-1');

  assert.equal(reset.temporaryPassword, 'one-time-password');
  assert.equal(reset.user?.id, 'worker-1');
  assert.deepEqual(transport.requests[0], {
    authenticated: true,
    idempotencyKey: transport.requests[0].idempotencyKey,
    method: 'POST',
    path: '/api/v1/users/worker-1/reset-password',
  });
  assert.deepEqual(transport.requests[2].body, { expectedVersion: 3 });
  assert.equal(transport.requests[2].path, '/api/v1/users/worker-1/activate');
  assert.deepEqual(transport.requests[3].body, { expectedVersion: 4 });
  assert.equal(transport.requests[3].path, '/api/v1/users/worker-1/deactivate');
  assert.equal(transport.requests[4].path, '/api/v1/users/worker-1/sessions');
  assert.equal(sessions[0].deviceLabel, 'ios · 1.0.0');
  assert.equal(transport.requests[5].path, '/api/v1/users/worker-1/sessions/session-1/revoke');
  assert.equal(transport.requests[6].path, '/api/v1/users/worker-1/sessions/revoke-all');
  for (const index of [0, 2, 3, 5, 6]) {
    assert.match(transport.requests[index].idempotencyKey, /^mobile-admin-/);
  }
});
