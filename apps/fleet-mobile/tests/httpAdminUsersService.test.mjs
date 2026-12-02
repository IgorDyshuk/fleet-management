import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError } from '@project-fleet/api-client';

import { HttpAdminUsersService } from '../src/services/admin/httpAdminUsersService.ts';
import { InMemoryAdminRecentEventsJournal } from '../src/services/admin/adminRecentEventsJournal.ts';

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

test('HTTP admin users adapter reads logist drivers through the role-safe projection', async () => {
  const transport = new FakeTransport([[worker]]);
  const service = new HttpAdminUsersService(transport);

  const users = await service.listLogistDrivers();

  assert.equal(users[0].id, 'worker-1');
  assert.deepEqual(transport.requests[0], {
    authenticated: true,
    method: 'GET',
    path: '/api/v1/logist/resources/drivers',
    query: { limit: 100, status: 'all' },
  });
});

test('HTTP logist users adapter uses role-safe detail, activity and session paths', async () => {
  const transport = new FakeTransport([
    {
      ...worker,
      activeShift: null,
      activity: [],
      activityMeta: { hasMore: false, nextCursor: null },
    },
    [],
    [],
  ]);
  const service = new HttpAdminUsersService(transport, null, {
    scope: 'logist',
  });

  await service.getUserById('driver / 1');
  await service.listUserSessions('driver / 1');

  assert.deepEqual(service.capabilities, {
    deletion: false,
    activation: true,
    edit: true,
    reset_password: true,
    role: false,
    sessions: true,
  });
  assert.deepEqual(
    transport.requests.map((request) => request.path),
    [
      '/api/v1/logist/resources/drivers/driver%20%2F%201',
      '/api/v1/logist/resources/drivers/driver%20%2F%201/activity',
      '/api/v1/logist/resources/drivers/driver%20%2F%201/sessions',
    ],
  );
});

test('HTTP logist users adapter never sends a role-change command', async () => {
  const transport = new FakeTransport([]);
  const service = new HttpAdminUsersService(transport, null, {
    scope: 'logist',
  });

  await assert.rejects(
    () => service.updateUserRole('driver-1', 'dispatcher', 3),
    (error) => error.code === 'ROLE_FORBIDDEN' && error.status === 403,
  );
  assert.equal(transport.requests.length, 0);
});

test('HTTP admin users adapter maps detail activity and treats a hidden worker as not found', async () => {
  const transport = new FakeTransport([
    {
      ...worker,
      activeShift: {
        id: 'shift-1',
        number: 42,
        startedAt: '2026-07-23T08:30:00.000Z',
        vehicle: {
          id: 'vehicle-1',
          name: 'Mercedes-Benz Sprinter',
          registrationNumber: 'AA 1020 ВК',
        },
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
    [
      {
        description: 'Користувача створено адміністратором',
        details: {},
        id: 'activity-1',
        occurredAt: '2026-07-23T08:00:00.000Z',
        tone: 'neutral',
        type: 'USER_CREATED',
      },
    ],
    new ApiError({ kind: 'not_found', code: 'USER_NOT_FOUND', status: 404 }),
  ]);
  const service = new HttpAdminUsersService(transport);

  const detail = await service.getUserById('worker 1');
  const missing = await service.getUserById('hidden-admin');

  assert.equal(transport.requests[0].path, '/api/v1/users/worker%201');
  assert.deepEqual(transport.requests[1], {
    authenticated: true,
    method: 'GET',
    path: '/api/v1/users/worker%201/activity',
    query: { limit: 50 },
  });
  assert.equal(detail?.accountStatus, 'active');
  assert.equal(detail?.systemStatus, 'on_shift');
  assert.deepEqual(detail?.activeShift, {
    id: 'shift-1',
    number: 42,
    startedAt: '2026-07-23T08:30:00.000Z',
    vehicle: {
      id: 'vehicle-1',
      name: 'Mercedes-Benz Sprinter',
      registrationNumber: 'AA 1020 ВК',
    },
  });
  assert.equal(detail?.activity[0].tone, 'info');
  assert.equal(missing, null);
});

test('HTTP admin users adapter rejects an active shift without the required vehicle snapshot', async () => {
  const transport = new FakeTransport([
    {
      ...worker,
      activeShift: {
        id: 'shift-1',
        number: 42,
        startedAt: '2026-07-23T08:30:00.000Z',
      },
      activity: [],
      activityMeta: { hasMore: false, nextCursor: null },
    },
  ]);
  const service = new HttpAdminUsersService(transport);

  await assert.rejects(
    () => service.getUserById('worker-1'),
    (error) =>
      error.code === 'ADMIN_USERS_RESPONSE_INVALID'
      && error.details?.reason === 'worker.activeShift.vehicle is missing or invalid.',
  );
});

test('HTTP admin users adapter hides raw backend auth activity codes', async () => {
  const transport = new FakeTransport([
    {
      ...worker,
      activeShift: null,
      activity: [
        {
          description: 'auth.login_succeeded',
          details: {},
          id: 'activity-login',
          occurredAt: '2026-07-28T10:48:00.000Z',
          tone: 'neutral',
          type: 'auth.login_succeeded',
        },
      ],
      activityMeta: { hasMore: false, nextCursor: null },
    },
  ]);
  const service = new HttpAdminUsersService(transport);

  const detail = await service.getUserById('worker-1');

  assert.equal(detail?.activity[0].description, 'Вхід виконано');
  assert.equal(detail?.activity[0].timeLabel, '28.07, 13:48');
  assert.equal(detail?.activity[0].tone, 'info');
});

test('HTTP admin users adapter explains password reset first login and shift activity', async () => {
  const transport = new FakeTransport([
    {
      ...worker,
      activeShift: {
        id: 'shift-1',
        number: 7,
        startedAt: '2026-07-28T10:14:00.000Z',
        vehicle: {
          id: 'vehicle-1',
          name: 'Mercedes-Benz Sprinter',
          registrationNumber: 'AA 1020 ВК',
        },
      },
      activity: [],
      activityMeta: { hasMore: false, nextCursor: null },
    },
    [
      {
        description: 'shift.started',
        details: {
          registrationNumber: 'AA 1020 BK',
          vehicleName: 'Mercedes-Benz Sprinter',
        },
        id: 'activity-shift-started',
        occurredAt: '2026-07-28T10:14:00.000Z',
        tone: 'neutral',
        type: 'shift.started',
      },
      {
        description: 'auth.login_succeeded',
        details: {},
        id: 'activity-login',
        occurredAt: '2026-07-28T10:14:00.000Z',
        tone: 'neutral',
        type: 'auth.login_succeeded',
      },
      {
        description: 'auth.password_change_completed',
        details: { firstLogin: true },
        id: 'activity-password-changed',
        occurredAt: '2026-07-28T10:13:00.000Z',
        tone: 'neutral',
        type: 'auth.password_change_completed',
      },
      {
        description: 'Активні сесії відкликано',
        details: {},
        id: 'activity-sessions-revoked',
        occurredAt: '2026-07-28T10:13:00.000Z',
        tone: 'danger',
        type: 'auth.sessions_revoked',
      },
      {
        description: 'user.password.reset.by.admin',
        details: {},
        id: 'activity-password-reset',
        occurredAt: '2026-07-28T10:13:00.000Z',
        tone: 'warning',
        type: 'user.password.reset.by.admin',
      },
      {
        description: 'shift.ended',
        details: {
          registrationNumber: 'AA 1020 BK',
          vehicleName: 'Mercedes-Benz Sprinter',
        },
        id: 'activity-shift-ended',
        occurredAt: '2026-07-28T10:30:00.000Z',
        tone: 'neutral',
        type: 'shift.ended',
      },
    ],
  ]);
  const service = new HttpAdminUsersService(transport);

  const detail = await service.getUserById('worker-1');

  assert.deepEqual(
    detail?.activity.map((activity) => activity.description),
    [
      'Зміну розпочато',
      'Вхід виконано',
      'Пароль змінено',
      'Активні сесії відкликано',
      'Пароль скинуто адміністратором',
      'Зміну завершено',
    ],
  );
  assert.equal(
    detail?.activity[0].context,
    'Mercedes-Benz Sprinter · AA 1020 BK',
  );
  assert.equal(detail?.activity[2].context, 'Перший вхід завершено');
  assert.equal(
    detail?.activity[5].context,
    'Mercedes-Benz Sprinter · AA 1020 BK',
  );
});

test('HTTP admin users adapter recognizes logout and shift lifecycle codes from type or description', async () => {
  const transport = new FakeTransport([
    {
      ...worker,
      activeShift: null,
      activity: [],
      activityMeta: { hasMore: false, nextCursor: null },
    },
    [
      {
        description: 'auth.logout',
        details: {
          activeShiftId: 'shift-12',
          activeShiftPreserved: true,
        },
        id: 'activity-logout',
        occurredAt: '2026-07-28T11:30:00.000Z',
        tone: 'neutral',
        type: 'user.activity',
      },
      {
        description: 'shift.started',
        details: {
          registrationNumber: 'AA 1020 BK',
          vehicleName: 'Mercedes-Benz Sprinter',
        },
        id: 'activity-shift-started',
        occurredAt: '2026-07-28T11:20:00.000Z',
        tone: 'neutral',
        type: 'user.activity',
      },
      {
        description: 'shift.force_ended',
        details: {
          breakdownReason: 'accident',
          registrationNumber: 'AA 1020 BK',
          vehicleName: 'Mercedes-Benz Sprinter',
        },
        id: 'activity-shift-ended',
        occurredAt: '2026-07-28T11:25:00.000Z',
        tone: 'warning',
        type: 'user.activity',
      },
    ],
  ]);
  const service = new HttpAdminUsersService(transport);

  const detail = await service.getUserById('worker-1');

  assert.deepEqual(
    detail?.activity.map((activity) => activity.description),
    ['Вихід з акаунта', 'Зміну розпочато', 'Зміну завершено достроково'],
  );
  assert.equal(detail?.activity[0].context, 'Зміну не завершено');
  assert.equal(
    detail?.activity[1].context,
    'Mercedes-Benz Sprinter · AA 1020 BK',
  );
  assert.equal(
    detail?.activity[2].context,
    'Mercedes-Benz Sprinter · AA 1020 BK · Поломка: ДТП',
  );
});

test('HTTP admin users adapter reads a complete server-side driver lifecycle with vehicle context', async () => {
  const transport = new FakeTransport([
    {
      ...worker,
      activeShift: null,
      activity: [],
      activityMeta: { hasMore: false, nextCursor: null },
    },
    [
      {
        description: 'auth.login_succeeded',
        details: { firstLogin: true },
        id: 'first-login',
        occurredAt: '2026-07-28T10:00:00.000Z',
        tone: 'neutral',
        type: 'auth.login_succeeded',
      },
      {
        description: 'auth.password_change_completed',
        details: { firstLogin: true },
        id: 'password-changed',
        occurredAt: '2026-07-28T10:01:00.000Z',
        tone: 'neutral',
        type: 'auth.password_change_completed',
      },
      {
        description: 'shift.started',
        details: {
          registrationNumber: 'AA 1020 BK',
          shiftId: 'shift-1',
          vehicleId: 'vehicle-1',
          vehicleName: 'Mercedes-Benz Sprinter',
        },
        id: 'shift-started',
        occurredAt: '2026-07-28T10:02:00.000Z',
        tone: 'neutral',
        type: 'shift.started',
      },
      {
        description: 'auth.logout_succeeded',
        details: { activeShiftId: 'shift-1', activeShiftPreserved: true },
        id: 'logout-preserved',
        occurredAt: '2026-07-28T10:03:00.000Z',
        tone: 'neutral',
        type: 'auth.logout_succeeded',
      },
      {
        description: 'auth.login_succeeded',
        details: {},
        id: 'login-again',
        occurredAt: '2026-07-28T10:04:00.000Z',
        tone: 'neutral',
        type: 'auth.login_succeeded',
      },
      {
        description: 'shift.ended',
        details: {
          registrationNumber: 'AA 1020 BK',
          shiftId: 'shift-1',
          vehicleId: 'vehicle-1',
          vehicleName: 'Mercedes-Benz Sprinter',
        },
        id: 'shift-ended',
        occurredAt: '2026-07-28T10:05:00.000Z',
        tone: 'neutral',
        type: 'shift.ended',
      },
      {
        description: 'shift.started',
        details: {
          registrationNumber: 'AA 1020 BK',
          shiftId: 'shift-2',
          vehicleId: 'vehicle-1',
          vehicleName: 'Mercedes-Benz Sprinter',
        },
        id: 'second-shift-started',
        occurredAt: '2026-07-28T10:06:00.000Z',
        tone: 'neutral',
        type: 'shift.started',
      },
      {
        description: 'shift.force_ended',
        details: {
          reason: 'wheel',
          registrationNumber: 'AA 1020 BK',
          shiftId: 'shift-2',
          vehicleId: 'vehicle-1',
          vehicleName: 'Mercedes-Benz Sprinter',
        },
        id: 'shift-force-ended',
        occurredAt: '2026-07-28T10:07:00.000Z',
        tone: 'warning',
        type: 'shift.force_ended',
      },
    ],
  ]);
  const service = new HttpAdminUsersService(transport);

  const detail = await service.getUserById('worker-1');

  assert.deepEqual(
    detail?.activity.map((activity) => [activity.description, activity.context]),
    [
      ['Вхід виконано', 'Перший вхід'],
      ['Пароль змінено', 'Перший вхід завершено'],
      ['Зміну розпочато', 'Mercedes-Benz Sprinter · AA 1020 BK'],
      ['Вихід з акаунта', 'Зміну не завершено'],
      ['Вхід виконано', undefined],
      ['Зміну завершено', 'Mercedes-Benz Sprinter · AA 1020 BK'],
      ['Зміну розпочато', 'Mercedes-Benz Sprinter · AA 1020 BK'],
      [
        'Зміну завершено достроково',
        'Mercedes-Benz Sprinter · AA 1020 BK · Поломка: Колесо',
      ],
    ],
  );
});

test('HTTP admin users adapter falls back to embedded activity if activity endpoint fails', async () => {
  const transport = new FakeTransport([
    {
      ...worker,
      activeShift: null,
      activity: [
        {
          description: 'shift.started',
          details: {},
          id: 'activity-shift-started',
          occurredAt: '2026-07-28T10:14:00.000Z',
          tone: 'neutral',
          type: 'shift.started',
        },
      ],
      activityMeta: { hasMore: false, nextCursor: null },
    },
    new ApiError({ kind: 'server', code: 'SERVER_ERROR', status: 500 }),
  ]);
  const service = new HttpAdminUsersService(transport);

  const detail = await service.getUserById('worker-1');

  assert.deepEqual(
    detail?.activity.map((activity) => activity.description),
    ['Зміну розпочато'],
  );
});

test('HTTP admin users adapter keeps meaningful backend activity copy', async () => {
  const transport = new FakeTransport([
    {
      ...worker,
      activeShift: null,
      activity: [
        {
          description: 'Вхід виконано з iPhone',
          details: {},
          id: 'activity-login-copy',
          occurredAt: '2026-07-28T10:48:00.000Z',
          tone: 'neutral',
          type: 'auth.login_succeeded',
        },
      ],
      activityMeta: { hasMore: false, nextCursor: null },
    },
  ]);
  const service = new HttpAdminUsersService(transport);

  const detail = await service.getUserById('worker-1');

  assert.equal(detail?.activity[0].description, 'Вхід виконано з iPhone');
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
  assert.equal(transport.requests.length, 3);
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
  assert.deepEqual(transport.requests[2], {
    authenticated: true,
    method: 'GET',
    path: '/api/v1/users/worker-1/activity',
    query: { limit: 50 },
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
    [],
  ]);
  const recentEvents = new InMemoryAdminRecentEventsJournal();
  const service = new HttpAdminUsersService(transport, recentEvents);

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
  assert.deepEqual(
    recentEvents.getEvents().map(({ description, title }) => ({
      description,
      title,
    })),
    [
      {
        description: 'Іван Петренко · Логіст',
        title: 'Змінено роль користувача',
      },
      {
        description: 'Іван Петренко · Водій',
        title: 'Користувача створено',
      },
    ],
  );
  assert.equal(transport.requests[2].method, 'GET');
  assert.equal(transport.requests[3].path, '/api/v1/users/worker-1/activity');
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
    [],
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
  assert.equal(transport.requests.length, 3);
  assert.equal(transport.requests[0].method, 'PATCH');
  assert.equal(transport.requests[1].method, 'GET');
  assert.equal(transport.requests[2].path, '/api/v1/users/worker-1/activity');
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
    [],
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
  assert.equal(transport.requests[2].path, '/api/v1/users/worker-1/activity');
  assert.deepEqual(transport.requests[3].body, { expectedVersion: 3 });
  assert.equal(transport.requests[3].path, '/api/v1/users/worker-1/activate');
  assert.deepEqual(transport.requests[4].body, { expectedVersion: 4 });
  assert.equal(transport.requests[4].path, '/api/v1/users/worker-1/deactivate');
  assert.equal(transport.requests[5].path, '/api/v1/users/worker-1/sessions');
  assert.equal(sessions[0].deviceLabel, 'ios · 1.0.0');
  assert.equal(transport.requests[6].path, '/api/v1/users/worker-1/sessions/session-1/revoke');
  assert.equal(transport.requests[7].path, '/api/v1/users/worker-1/sessions/revoke-all');
  for (const index of [0, 3, 4, 6, 7]) {
    assert.match(transport.requests[index].idempotencyKey, /^mobile-admin-/);
  }
});

test('HTTP deletion preserves the caller key and sends only the current version', async () => {
  const result = { userId: 'worker / 1', deletedAt: '2026-11-18T12:00:00.000Z' };
  const transport = new FakeTransport([result, result]);
  const journal = new InMemoryAdminRecentEventsJournal();
  const service = new HttpAdminUsersService(transport, journal);
  const input = { expectedVersion: 7, idempotencyKey: 'delete-key' };
  assert.equal(service.capabilities.deletion, true);
  assert.deepEqual(await service.deleteUser(result.userId, input), result);
  assert.deepEqual(await service.deleteUser(result.userId, input), result);
  assert.deepEqual(transport.requests[0], {
    authenticated: true, body: { expectedVersion: 7 }, idempotencyKey: 'delete-key',
    method: 'POST', path: '/api/v1/users/worker%20%2F%201/delete',
  });
  assert.deepEqual(transport.requests[0], transport.requests[1]);
  assert.deepEqual(journal.getEvents(), []);
});

test('HTTP deletion rejects logist calls and invalid commands before network access', async () => {
  const transport = new FakeTransport([]);
  const input = { expectedVersion: 1, idempotencyKey: 'key' };
  await assert.rejects(() => new HttpAdminUsersService(transport, null, { scope: 'logist' })
    .deleteUser('worker-1', input), (e) => e.status === 403);
  const service = new HttpAdminUsersService(transport);
  for (const invalid of [null, {}, { ...input, expectedVersion: 0 },
    { ...input, expectedVersion: 1.5 }, { ...input, idempotencyKey: ' ' }]) {
    await assert.rejects(() => service.deleteUser('worker-1', invalid), (e) => e.code === 'VALIDATION_ERROR');
  }
  assert.deepEqual(transport.requests, []);
});

test('HTTP deletion validates result identity and time without retrying the command', async () => {
  for (const result of [null, {}, { userId: 'other', deletedAt: '2026-11-18T12:00:00Z' },
    { userId: 'worker-1', deletedAt: 'invalid' }]) {
    const transport = new FakeTransport([result]);
    await assert.rejects(() => new HttpAdminUsersService(transport).deleteUser('worker-1', {
      expectedVersion: 1, idempotencyKey: 'key',
    }), (e) => e.code === 'ADMIN_USERS_RESPONSE_INVALID');
    assert.equal(transport.requests.length, 1);
  }
});

test('HTTP deletion preserves backend blocker, version and authorization errors', async () => {
  for (const [code, status] of [['USER_DELETION_BLOCKED', 409], ['VERSION_CONFLICT', 409],
    ['USER_NOT_FOUND', 404], ['FORBIDDEN_ROLE', 403], ['IDEMPOTENCY_KEY_REUSED', 409]]) {
    const error = new ApiError({ code, status, kind: status === 409 ? 'conflict' : 'forbidden',
      message: 'Backend explanation', details: { blockers: [{ type: 'active_shift' }] } });
    const service = new HttpAdminUsersService(new FakeTransport([error]));
    await assert.rejects(() => service.deleteUser('worker-1', { expectedVersion: 1, idempotencyKey: 'key' }),
      (e) => e === error);
  }
});

test('HTTP logist history-only refresh reads the role-safe activity endpoint without a detail request', async () => {
  const transport = new FakeTransport([[]]);
  const service = new HttpAdminUsersService(transport, null, { scope: 'logist' });
  assert.deepEqual(await service.listUserActivity('driver / 1'), []);
  assert.equal(transport.requests.length, 1);
  assert.equal(transport.requests[0].path, '/api/v1/logist/resources/drivers/driver%20%2F%201/activity');
  assert.deepEqual(transport.requests[0].query, { limit: 50 });
});

test('history-only refresh exposes transport failures instead of replacing cached activity with an empty list', async () => {
  const service = new HttpAdminUsersService(new FakeTransport([new Error('offline')]));
  await assert.rejects(service.listUserActivity('worker-1'), /offline/);
});
