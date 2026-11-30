import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ApiError,
  HttpAdminUsersService,
  HttpAuthService,
  HttpDriverService,
} from '../src/index.ts';

const config = {
  baseUrl: 'https://api.example.invalid',
  timeoutMs: 15_000,
};

const makeUser = (overrides = {}) => ({
  id: 'user-1',
  role: 'admin',
  firstName: 'Test',
  lastName: 'User',
  phone: '+380671112233',
  email: null,
  isActive: true,
  mustChangePassword: false,
  profileCompleted: true,
  version: 1,
  ...overrides,
});

const authenticatedLogin = (overrides = {}) => ({
  authenticationStatus: 'AUTHENTICATED',
  accessToken: 'fake-access-token',
  refreshToken: 'fake-refresh-token',
  accessTokenExpiresAt: '2027-01-01T00:00:00.000Z',
  refreshTokenExpiresAt: '2027-02-01T00:00:00.000Z',
  user: makeUser(),
  device: {
    id: 'device-1',
    installationId: 'fake-installation-id',
    platform: 'ios',
    appVersion: 'test',
    buildNumber: 'test',
  },
  ...overrides,
});

const passwordChangeRequired = (overrides = {}) => ({
  authenticationStatus: 'PASSWORD_CHANGE_REQUIRED',
  passwordChangeToken: 'fake-password-change-token',
  expiresAt: '2027-01-01T00:00:00.000Z',
  ...overrides,
});

const storedSession = (overrides = {}) => ({
  accessToken: 'stored-access-token',
  refreshToken: 'stored-refresh-token',
  accessTokenExpiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
  refreshTokenExpiresAt: new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
  ...overrides,
});

const refreshedSession = (overrides = {}) => ({
  accessToken: 'refreshed-access-token',
  refreshToken: 'refreshed-refresh-token',
  accessTokenExpiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
  refreshTokenExpiresAt: new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
  ...overrides,
});

class TestSessionStorage {
  session = null;
  challenge = null;
  failSave = false;
  failChallengeClear = false;
  clearCalls = 0;

  async load() {
    return this.session;
  }

  async save(session) {
    if (this.failSave) {
      throw new ApiError({
        kind: 'unknown',
        code: 'SECURE_STORAGE_WRITE_FAILED',
        message: 'storage unavailable',
      });
    }
    this.session = { ...session };
  }

  async clear() {
    this.clearCalls += 1;
    this.session = null;
    this.challenge = null;
  }

  async loadFirstLoginChallenge() {
    return this.challenge;
  }

  async saveFirstLoginChallenge(challenge) {
    this.challenge = { ...challenge };
  }

  async clearFirstLoginChallenge() {
    if (this.failChallengeClear) {
      throw new ApiError({
        kind: 'unknown',
        code: 'SECURE_STORAGE_CLEAR_FAILED',
        message: 'storage unavailable',
      });
    }
    this.challenge = null;
  }
}

class RecordingTransport {
  calls = [];

  constructor(responses) {
    this.responses = [...responses];
  }

  async request(request) {
    this.calls.push(request);
    const next = this.responses.shift();
    if (next instanceof Error) {
      throw next;
    }
    return next;
  }
}

const mobileInput = (platform = 'ios') => ({
  login: '  test@example.invalid  ',
  password: ' fake-password ',
  device: {
    installationId: `fake-installation-${platform}`,
    platform,
    appVersion: 'test-version',
    buildNumber: 'test-build',
  },
});

test('HttpAuthService sends the approved login DTO, stores tokens and resolves admin from /me', async () => {
  const storage = new TestSessionStorage();
  const transport = new RecordingTransport([
    authenticatedLogin(),
    makeUser({ role: 'admin' }),
  ]);
  const service = new HttpAuthService(transport, storage, config);

  const result = await service.login(mobileInput());

  assert.deepEqual(result, { status: 'authenticated', user: makeUser() });
  assert.equal(transport.calls.length, 2);
  assert.deepEqual(transport.calls[0], {
    method: 'POST',
    path: '/api/v1/auth/login',
    body: {
      login: 'test@example.invalid',
      password: ' fake-password ',
      device: mobileInput().device,
    },
  });
  assert.deepEqual(transport.calls[1], {
    method: 'GET',
    path: '/api/v1/me',
    authenticated: true,
  });
  assert.equal(storage.session?.accessToken, 'fake-access-token');
  assert.equal(storage.session?.refreshToken, 'fake-refresh-token');
  assert.equal(storage.session?.registeredDeviceId, 'device-1');
  assert.equal(storage.challenge, null);
});

test('HttpAuthService accepts a compact login user preview and resolves the complete user from /me', async () => {
  const storage = new TestSessionStorage();
  const compactLoginUser = {
    id: 'user-1',
    fullName: 'Test User',
    role: 'admin',
    isActive: true,
  };
  const transport = new RecordingTransport([
    authenticatedLogin({ user: compactLoginUser }),
    makeUser({ role: 'admin' }),
  ]);
  const service = new HttpAuthService(transport, storage, config);

  const result = await service.login(mobileInput());

  assert.deepEqual(result, { status: 'authenticated', user: makeUser() });
  assert.equal(transport.calls.length, 2);
  assert.equal(storage.session?.accessToken, 'fake-access-token');
});

test('HttpAuthService always uses the authoritative /me role instead of login preview role', async () => {
  const storage = new TestSessionStorage();
  const service = new HttpAuthService(
    new RecordingTransport([
      authenticatedLogin({ user: makeUser({ role: 'driver' }) }),
      makeUser({ role: 'logist' }),
    ]),
    storage,
    config,
  );

  const result = await service.login(mobileInput());

  assert.equal(result.status, 'authenticated');
  assert.equal(result.user.role, 'logist');
});

test('HttpAuthService accepts iOS, Android and web device data without hardcoded installation IDs', async () => {
  for (const platform of ['ios', 'android', 'web']) {
    const storage = new TestSessionStorage();
    const transport = new RecordingTransport([
      authenticatedLogin({ device: { ...authenticatedLogin().device, platform } }),
      makeUser({ role: 'driver' }),
    ]);
    const service = new HttpAuthService(transport, storage, config);
    const input = mobileInput(platform);

    const result = await service.login(input);

    assert.equal(result.status, 'authenticated');
    assert.equal(result.user.role, 'driver');
    assert.equal(transport.calls[0].body.device.platform, platform);
    assert.equal(
      transport.calls[0].body.device.installationId,
      input.device.installationId,
    );
  }
});

test('HttpAuthService rejects unsupported mobile roles instead of routing them as admin or driver', async () => {
  const transport = new RecordingTransport([
    authenticatedLogin(),
    makeUser({ role: 'unknown-role' }),
  ]);
  const storage = new TestSessionStorage();
  const service = new HttpAuthService(transport, storage, config);

  await assert.rejects(service.login(mobileInput()), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'AUTH_RESPONSE_INVALID');
    return true;
  });
  assert.equal(await storage.load(), null);
});

test('HttpAuthService keeps PASSWORD_CHANGE_REQUIRED out of the authenticated session', async () => {
  const storage = new TestSessionStorage();
  const transport = new RecordingTransport([passwordChangeRequired()]);
  const service = new HttpAuthService(transport, storage, config);

  const result = await service.login(mobileInput());

  assert.equal(result.status, 'password_change_required');
  assert.equal(result.passwordChangeFlow, 'available');
  assert.equal(result.user, null);
  assert.equal(result.login, 'test@example.invalid');
  assert.equal(await storage.load(), null);
  assert.deepEqual(await storage.loadFirstLoginChallenge(), {
    passwordChangeToken: 'fake-password-change-token',
    passwordChangeTokenExpiresAt: '2027-01-01T00:00:00.000Z',
  });
  assert.equal(transport.calls.length, 1);
});

test('HttpAuthService does not require a user preview during unauthenticated first login', async () => {
  const storage = new TestSessionStorage();
  const transport = new RecordingTransport([
    passwordChangeRequired(),
  ]);
  const service = new HttpAuthService(transport, storage, config);

  const result = await service.login(mobileInput());

  assert.equal(result.status, 'password_change_required');
  assert.equal(result.user, null);
  assert.equal(result.login, 'test@example.invalid');
  assert.equal(await storage.load(), null);
});

test('HttpAuthService completes first login from the Secure Store challenge and resolves the user from /me', async () => {
  const storage = new TestSessionStorage();
  storage.challenge = {
    passwordChangeToken: 'fake-password-change-token',
    passwordChangeTokenExpiresAt: '2027-01-01T00:00:00.000Z',
  };
  const transport = new RecordingTransport([
    authenticatedLogin({ user: { id: 'user-1', fullName: 'Test User', role: 'admin' } }),
    makeUser({ role: 'admin' }),
  ]);
  const service = new HttpAuthService(transport, storage, config);

  const user = await service.completeFirstLogin({
    newPassword: 'fake-new-password',
    device: mobileInput().device,
  });

  assert.deepEqual(user, makeUser({ role: 'admin' }));
  assert.deepEqual(transport.calls, [
    {
      method: 'POST',
      path: '/api/v1/auth/complete-first-login',
      body: {
        passwordChangeToken: 'fake-password-change-token',
        newPassword: 'fake-new-password',
        device: mobileInput().device,
      },
    },
    {
      method: 'GET',
      path: '/api/v1/me',
      authenticated: true,
    },
  ]);
  assert.equal(storage.session?.accessToken, 'fake-access-token');
  assert.equal(storage.session?.refreshToken, 'fake-refresh-token');
  assert.equal(await storage.loadFirstLoginChallenge(), null);
});

test('HttpAuthService uses the /me role after first-login completion for every mobile destination', async () => {
  for (const role of ['admin', 'driver', 'logist', 'dispatcher']) {
    const storage = new TestSessionStorage();
    storage.challenge = {
      passwordChangeToken: 'fake-password-change-token',
      passwordChangeTokenExpiresAt: '2027-01-01T00:00:00.000Z',
    };
    const service = new HttpAuthService(
      new RecordingTransport([authenticatedLogin(), makeUser({ role })]),
      storage,
      config,
    );

    const user = await service.completeFirstLogin({
      newPassword: 'fake-new-password',
      device: mobileInput().device,
    });

    assert.equal(user.role, role);
  }
});

test('HttpAuthService rejects first-login completion without a locally stored challenge', async () => {
  const transport = new RecordingTransport([]);
  const service = new HttpAuthService(transport, new TestSessionStorage(), config);

  await assert.rejects(
    service.completeFirstLogin({ newPassword: 'fake-new-password' }),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, 'PASSWORD_CHANGE_TOKEN_INVALID');
      return true;
    },
  );
  assert.equal(transport.calls.length, 0);
});

test('HttpAuthService clears invalid or expired challenges and never creates a session', async () => {
  for (const code of [
    'PASSWORD_CHANGE_TOKEN_EXPIRED',
    'PASSWORD_CHANGE_TOKEN_INVALID',
  ]) {
    const storage = new TestSessionStorage();
    storage.challenge = {
      passwordChangeToken: 'fake-password-change-token',
      passwordChangeTokenExpiresAt: '2027-01-01T00:00:00.000Z',
    };
    const service = new HttpAuthService(
      new RecordingTransport([
        new ApiError({
          kind: 'unauthorized',
          code,
          message: 'challenge failed',
          status: 401,
        }),
      ]),
      storage,
      config,
    );

    await assert.rejects(
      service.completeFirstLogin({ newPassword: 'fake-new-password' }),
      (error) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.code, code);
        return true;
      },
    );
    assert.equal(await storage.load(), null);
    assert.equal(await storage.loadFirstLoginChallenge(), null);
  }
});

test('HttpAuthService clears session and challenge when first-login succeeds but /me cannot confirm it', async () => {
  const storage = new TestSessionStorage();
  storage.challenge = {
    passwordChangeToken: 'fake-password-change-token',
    passwordChangeTokenExpiresAt: '2027-01-01T00:00:00.000Z',
  };
  const service = new HttpAuthService(
    new RecordingTransport([
      authenticatedLogin(),
      new ApiError({
        kind: 'network',
        code: 'NETWORK_ERROR',
        message: 'offline',
      }),
    ]),
    storage,
    config,
  );

  await assert.rejects(
    service.completeFirstLogin({ newPassword: 'fake-new-password' }),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, 'FIRST_LOGIN_REAUTHENTICATION_REQUIRED');
      return true;
    },
  );
  assert.equal(await storage.load(), null);
  assert.equal(await storage.loadFirstLoginChallenge(), null);
});

test('HttpAuthService requires a new sign-in when the completed first-login session cannot be saved', async () => {
  const storage = new TestSessionStorage();
  storage.failSave = true;
  storage.challenge = {
    passwordChangeToken: 'fake-password-change-token',
    passwordChangeTokenExpiresAt: '2027-01-01T00:00:00.000Z',
  };
  const service = new HttpAuthService(
    new RecordingTransport([authenticatedLogin()]),
    storage,
    config,
  );

  await assert.rejects(
    service.completeFirstLogin({ newPassword: 'fake-new-password' }),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, 'FIRST_LOGIN_REAUTHENTICATION_REQUIRED');
      return true;
    },
  );
  assert.equal(await storage.load(), null);
  assert.equal(await storage.loadFirstLoginChallenge(), null);
});

test('HttpAuthService requires a new sign-in when a successful first-login response is malformed', async () => {
  const storage = new TestSessionStorage();
  storage.challenge = {
    passwordChangeToken: 'fake-password-change-token',
    passwordChangeTokenExpiresAt: '2027-01-01T00:00:00.000Z',
  };
  const service = new HttpAuthService(
    new RecordingTransport([{ authenticationStatus: 'AUTHENTICATED' }]),
    storage,
    config,
  );

  await assert.rejects(
    service.completeFirstLogin({ newPassword: 'fake-new-password' }),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, 'FIRST_LOGIN_REAUTHENTICATION_REQUIRED');
      return true;
    },
  );
  assert.equal(await storage.load(), null);
  assert.equal(await storage.loadFirstLoginChallenge(), null);
});

test('HttpAuthService keeps a confirmed session when challenge cleanup fails after success', async () => {
  const storage = new TestSessionStorage();
  storage.failChallengeClear = true;
  storage.challenge = {
    passwordChangeToken: 'fake-password-change-token',
    passwordChangeTokenExpiresAt: '2027-01-01T00:00:00.000Z',
  };
  const service = new HttpAuthService(
    new RecordingTransport([authenticatedLogin(), makeUser()]),
    storage,
    config,
  );

  const user = await service.completeFirstLogin({
    newPassword: 'fake-new-password',
  });

  assert.equal(user.id, 'user-1');
  assert.equal((await storage.load())?.accessToken, 'fake-access-token');
  assert.equal(
    (await storage.loadFirstLoginChallenge())?.passwordChangeToken,
    'fake-password-change-token',
  );
});

test('HttpAuthService cancels first login by clearing only its challenge', async () => {
  const storage = new TestSessionStorage();
  storage.session = {
    accessToken: 'fake-access-token',
    refreshToken: 'fake-refresh-token',
    accessTokenExpiresAt: '2027-01-01T00:00:00.000Z',
    refreshTokenExpiresAt: '2027-02-01T00:00:00.000Z',
  };
  storage.challenge = {
    passwordChangeToken: 'fake-password-change-token',
    passwordChangeTokenExpiresAt: '2027-01-01T00:00:00.000Z',
  };
  const service = new HttpAuthService(new RecordingTransport([]), storage, config);

  await service.cancelFirstLogin();

  assert.equal(await storage.loadFirstLoginChallenge(), null);
  assert.equal((await storage.load())?.accessToken, 'fake-access-token');
});

test('HttpAuthService clears a partial session when /me fails and never retries a 401', async () => {
  const unauthorized = new ApiError({
    kind: 'unauthorized',
    code: 'INVALID_CREDENTIALS',
    message: 'invalid',
    status: 401,
  });
  const storage = new TestSessionStorage();
  const transport = new RecordingTransport([authenticatedLogin(), unauthorized]);
  const service = new HttpAuthService(transport, storage, config);

  await assert.rejects(service.login(mobileInput()), (error) => {
    assert.equal(error, unauthorized);
    return true;
  });
  assert.equal(await storage.load(), null);
  assert.equal(transport.calls.length, 2);
});

test('HttpAuthService propagates typed backend and transport failures without exposing credentials', async () => {
  const cases = [
    new ApiError({
      kind: 'unauthorized',
      code: 'INVALID_CREDENTIALS',
      message: 'invalid',
      status: 401,
    }),
    new ApiError({ kind: 'network', code: 'NETWORK_ERROR', message: 'offline' }),
    new ApiError({ kind: 'timeout', code: 'REQUEST_TIMEOUT', message: 'timeout' }),
  ];

  for (const expected of cases) {
    const transport = new RecordingTransport([expected]);
    const service = new HttpAuthService(transport, new TestSessionStorage(), config);
    await assert.rejects(service.login(mobileInput()), (error) => {
      assert.equal(error, expected);
      return true;
    });
    assert.equal(transport.calls.length, 1);
  }
});

test('HttpAuthService rejects an inactive account from /me and clears its partial session', async () => {
  const storage = new TestSessionStorage();
  const inactive = makeUser({ isActive: false });
  const service = new HttpAuthService(
    new RecordingTransport([authenticatedLogin(), inactive]),
    storage,
    config,
  );

  await assert.rejects(service.login(mobileInput()), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'USER_INACTIVE');
    assert.equal(error.status, 403);
    return true;
  });
  assert.equal(await storage.load(), null);
});

test('HttpAuthService rejects malformed login and /me responses and cleans storage', async () => {
  const malformedLogin = new HttpAuthService(
    new RecordingTransport([{ authenticationStatus: 'AUTHENTICATED' }]),
    new TestSessionStorage(),
    config,
  );
  await assert.rejects(malformedLogin.login(mobileInput()), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'AUTH_RESPONSE_INVALID');
    return true;
  });

  const storage = new TestSessionStorage();
  const malformedMe = new HttpAuthService(
    new RecordingTransport([authenticatedLogin(), { id: 'user-1' }]),
    storage,
    config,
  );
  await assert.rejects(malformedMe.login(mobileInput()), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'AUTH_RESPONSE_INVALID');
    return true;
  });
  assert.equal(await storage.load(), null);
});

test('HttpAuthService treats secure storage failure as a failed sign-in and skips /me', async () => {
  const storage = new TestSessionStorage();
  storage.failSave = true;
  const transport = new RecordingTransport([authenticatedLogin()]);
  const service = new HttpAuthService(transport, storage, config);

  await assert.rejects(service.login(mobileInput()), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'SECURE_STORAGE_WRITE_FAILED');
    return true;
  });
  assert.equal(transport.calls.length, 1);
  assert.equal(await storage.load(), null);
});

test('HttpAuthService restores a valid session with /me and does not refresh it needlessly', async () => {
  const storage = new TestSessionStorage();
  storage.session = storedSession();
  const transport = new RecordingTransport([makeUser({ role: 'logist' })]);
  const service = new HttpAuthService(transport, storage, config);

  assert.deepEqual(await service.restoreSession(), makeUser({ role: 'logist' }));
  assert.deepEqual(transport.calls, [
    {
      method: 'GET',
      path: '/api/v1/me',
      authenticated: true,
    },
  ]);
  assert.equal((await storage.load())?.accessToken, 'stored-access-token');
});

test('HttpAuthService refreshes an expired or soon-to-expire access token before restoring /me', async () => {
  const storage = new TestSessionStorage();
  storage.session = storedSession({
    accessTokenExpiresAt: new Date(Date.now() + 30_000).toISOString(),
  });
  const replacement = refreshedSession();
  const transport = new RecordingTransport([replacement, makeUser({ role: 'driver' })]);
  const service = new HttpAuthService(transport, storage, config);

  assert.deepEqual(await service.restoreSession(), makeUser({ role: 'driver' }));
  assert.deepEqual(transport.calls, [
    {
      method: 'POST',
      path: '/api/v1/auth/refresh',
      body: { refreshToken: 'stored-refresh-token' },
    },
    {
      method: 'GET',
      path: '/api/v1/me',
      authenticated: true,
    },
  ]);
  assert.equal((await storage.load())?.accessToken, replacement.accessToken);
  assert.equal((await storage.load())?.refreshToken, replacement.refreshToken);
});

test('HttpAuthService uses an injected clock for the refresh skew boundary', async () => {
  const fixedNow = Date.parse('2026-07-22T12:00:00.000Z');
  const storage = new TestSessionStorage();
  storage.session = storedSession({
    accessTokenExpiresAt: new Date(fixedNow + 60_000).toISOString(),
  });
  const transport = new RecordingTransport([
    refreshedSession(),
    makeUser({ role: 'admin' }),
  ]);
  const service = new HttpAuthService(transport, storage, {
    ...config,
    now: () => fixedNow,
  });

  await service.restoreSession();

  assert.equal(transport.calls[0].path, '/api/v1/auth/refresh');
});

test('HttpAuthService shares one refresh request between simultaneous callers', async () => {
  const storage = new TestSessionStorage();
  storage.session = storedSession();
  const replacement = refreshedSession();
  const transport = new RecordingTransport([replacement, makeUser({ role: 'admin' })]);
  const service = new HttpAuthService(transport, storage, config);

  const [firstUser, secondUser] = await Promise.all([
    service.refresh(),
    service.refresh(),
  ]);

  assert.deepEqual(firstUser, makeUser({ role: 'admin' }));
  assert.deepEqual(secondUser, makeUser({ role: 'admin' }));
  assert.equal(transport.calls.length, 2);
  assert.equal(transport.calls[0].path, '/api/v1/auth/refresh');
  assert.equal(transport.calls[1].path, '/api/v1/me');
});

test('HttpAuthService shares one refresh request between five callers and can refresh again after success', async () => {
  const storage = new TestSessionStorage();
  storage.session = storedSession();
  const first = refreshedSession();
  const second = refreshedSession({
    accessToken: 'second-refreshed-access-token',
    refreshToken: 'second-refreshed-refresh-token',
  });
  const transport = new RecordingTransport([
    first,
    makeUser({ role: 'admin' }),
    second,
    makeUser({ role: 'admin' }),
  ]);
  const service = new HttpAuthService(transport, storage, config);

  const users = await Promise.all(Array.from({ length: 5 }, () => service.refresh()));
  assert.equal(users.every((user) => user.role === 'admin'), true);
  assert.equal(
    transport.calls.filter((call) => call.path === '/api/v1/auth/refresh').length,
    1,
  );

  await service.refresh();
  assert.equal(
    transport.calls.filter((call) => call.path === '/api/v1/auth/refresh').length,
    2,
  );
  assert.equal((await storage.load())?.refreshToken, second.refreshToken);
});

test('HttpAuthService releases failed single-flight refresh work for a later retry', async () => {
  const storage = new TestSessionStorage();
  storage.session = storedSession();
  const temporaryFailure = new ApiError({
    kind: 'network',
    code: 'NETWORK_ERROR',
    message: 'offline',
  });
  const replacement = refreshedSession();
  const transport = new RecordingTransport([
    temporaryFailure,
    replacement,
    makeUser({ role: 'driver' }),
  ]);
  const service = new HttpAuthService(transport, storage, config);

  const outcomes = await Promise.allSettled([
    service.refresh(),
    service.refresh(),
  ]);
  assert.equal(outcomes.every((outcome) => outcome.status === 'rejected'), true);
  assert.equal(await storage.load() instanceof Object, true);
  assert.equal(transport.calls.length, 1);

  const user = await service.refresh();
  assert.equal(user.role, 'driver');
  assert.equal(transport.calls.length, 3);
});

test('HttpAuthService shares refresh work between simultaneous expired-session bootstraps', async () => {
  const storage = new TestSessionStorage();
  storage.session = storedSession({
    accessTokenExpiresAt: new Date(Date.now() - 1_000).toISOString(),
  });
  const transport = new RecordingTransport([
    refreshedSession(),
    makeUser({ role: 'driver' }),
    makeUser({ role: 'driver' }),
  ]);
  const service = new HttpAuthService(transport, storage, config);

  const [first, second] = await Promise.all([
    service.restoreSession(),
    service.restoreSession(),
  ]);

  assert.equal(first?.role, 'driver');
  assert.equal(second?.role, 'driver');
  assert.equal(
    transport.calls.filter((call) => call.path === '/api/v1/auth/refresh').length,
    1,
  );
});

test('HttpAuthService clears a rejected stored session and returns to sign-in on bootstrap', async () => {
  const storage = new TestSessionStorage();
  storage.session = storedSession({
    accessTokenExpiresAt: new Date(Date.now() - 1_000).toISOString(),
  });
  const rejectedRefresh = new ApiError({
    kind: 'unauthorized',
    code: 'REFRESH_TOKEN_INVALID',
    message: 'refresh token is invalid',
    status: 401,
  });
  const transport = new RecordingTransport([rejectedRefresh]);
  const service = new HttpAuthService(transport, storage, config);

  assert.equal(await service.restoreSession(), null);
  assert.equal(await storage.load(), null);
  assert.equal(transport.calls.length, 1);
});

test('HttpAuthService reports a rejected manual refresh after clearing the stored session', async () => {
  const storage = new TestSessionStorage();
  storage.session = storedSession();
  const rejectedRefresh = new ApiError({
    kind: 'forbidden',
    code: 'USER_INACTIVE',
    message: 'inactive',
    status: 403,
  });
  const service = new HttpAuthService(
    new RecordingTransport([rejectedRefresh]),
    storage,
    config,
  );

  await assert.rejects(service.refresh(), (error) => {
    assert.equal(error, rejectedRefresh);
    return true;
  });
  assert.equal(await storage.load(), null);
});

test('HttpAuthService sends the approved authenticated logout DTO and clears all local auth material', async () => {
  const storage = new TestSessionStorage();
  storage.session = storedSession();
  storage.challenge = {
    passwordChangeToken: 'first-login-secret',
    passwordChangeTokenExpiresAt: '2027-01-01T00:00:00.000Z',
  };
  const transport = new RecordingTransport([
    {
      loggedOut: true,
      sessionsRevoked: 0,
      activeShiftPreserved: true,
      activeShiftId: 'shift-1',
    },
  ]);
  const service = new HttpAuthService(transport, storage, config);

  const result = await service.logout({ activeShiftHandling: 'none' });

  assert.deepEqual(result, {
    loggedOut: true,
    activeShiftPreserved: true,
    activeShiftId: 'shift-1',
  });
  assert.deepEqual(transport.calls, [
    {
      method: 'POST',
      path: '/api/v1/auth/logout',
      authenticated: true,
      body: { activeShiftHandling: 'none' },
    },
  ]);
  assert.equal(await storage.load(), null);
  assert.equal(await storage.loadFirstLoginChallenge(), null);
});

test('HttpAuthService completes the pending administrator profile with an idempotent command', async () => {
  const storage = new TestSessionStorage();
  storage.session = storedSession();
  const transport = new RecordingTransport([
    {
      user: makeUser({
        firstName: 'Smoke',
        lastName: 'Admin',
        phone: '+380670000777',
        profileCompleted: true,
        version: 2,
      }),
      bootstrapLoginDisabled: true,
    },
  ]);
  const service = new HttpAuthService(transport, storage, {
    ...config,
    createIdempotencyKey: () => 'profile-command-1',
  });

  const user = await service.completeProfile({
    firstName: 'Smoke',
    lastName: 'Admin',
    phone: '+380670000777',
    email: null,
  });

  assert.equal(user.profileCompleted, true);
  assert.deepEqual(transport.calls, [
    {
      method: 'POST',
      path: '/api/v1/me/complete-profile',
      authenticated: true,
      idempotencyKey: 'profile-command-1',
      body: {
        firstName: 'Smoke',
        lastName: 'Admin',
        phone: '+380670000777',
        email: null,
      },
    },
  ]);
});

test('HttpAuthService calls logout-all and removes local auth material only after success', async () => {
  const storage = new TestSessionStorage();
  storage.session = storedSession();
  storage.challenge = {
    passwordChangeToken: 'first-login-secret',
    passwordChangeTokenExpiresAt: '2027-01-01T00:00:00.000Z',
  };
  const transport = new RecordingTransport([
    {
      loggedOut: true,
      sessionsRevoked: 4,
      activeShiftPreserved: true,
      activeShiftId: null,
    },
  ]);
  const service = new HttpAuthService(transport, storage, config);

  const result = await service.logoutAll();

  assert.deepEqual(result, { loggedOut: true, sessionsRevoked: 4 });
  assert.deepEqual(transport.calls, [
    {
      method: 'POST',
      path: '/api/v1/auth/logout-all',
      authenticated: true,
    },
  ]);
  assert.equal(await storage.load(), null);
  assert.equal(await storage.loadFirstLoginChallenge(), null);
});

test('HttpAuthService shares concurrent logout calls and does not call logout-all', async () => {
  const storage = new TestSessionStorage();
  storage.session = storedSession();
  const transport = new RecordingTransport([
    {
      loggedOut: true,
      sessionsRevoked: 0,
      activeShiftPreserved: false,
      activeShiftId: null,
    },
  ]);
  const service = new HttpAuthService(transport, storage, config);

  const [first, second] = await Promise.all([
    service.logout({ activeShiftHandling: 'none' }),
    service.logout({ activeShiftHandling: 'none' }),
  ]);

  assert.deepEqual(first, second);
  assert.equal(transport.calls.length, 1);
  assert.equal(transport.calls[0].path, '/api/v1/auth/logout');
  assert.notEqual(transport.calls[0].path, '/api/v1/auth/logout-all');
});

test('HttpAuthService treats an invalid logout session as signed out and clears local session', async () => {
  const storage = new TestSessionStorage();
  storage.session = storedSession();
  const rejectedLogout = new ApiError({
    kind: 'unauthorized',
    code: 'SESSION_NOT_FOUND',
    message: 'session is no longer valid',
    status: 401,
  });
  const service = new HttpAuthService(
    new RecordingTransport([rejectedLogout]),
    storage,
    config,
  );

  await assert.rejects(service.logout({ activeShiftHandling: 'none' }), (error) => {
    assert.equal(error, rejectedLogout);
    return true;
  });
  assert.equal(await storage.load(), null);
});

test('HttpAuthService keeps local auth material after a temporary logout network failure', async () => {
  const storage = new TestSessionStorage();
  storage.session = storedSession();
  const networkFailure = new ApiError({
    kind: 'network',
    code: 'NETWORK_ERROR',
    message: 'offline',
  });
  const service = new HttpAuthService(
    new RecordingTransport([networkFailure]),
    storage,
    config,
  );

  await assert.rejects(service.logout({ activeShiftHandling: 'none' }), (error) => {
    assert.equal(error, networkFailure);
    return true;
  });
  assert.equal((await storage.load())?.accessToken, 'stored-access-token');
});

test('a refresh that completes after logout cannot restore the local session', async () => {
  const storage = new TestSessionStorage();
  storage.session = storedSession();
  let resolveRefresh;
  const refreshResponse = new Promise((resolve) => {
    resolveRefresh = resolve;
  });
  const calls = [];
  const transport = {
    async request(request) {
      calls.push(request);
      if (request.path === '/api/v1/auth/refresh') {
        return refreshResponse;
      }
      if (request.path === '/api/v1/auth/logout') {
        return {
          loggedOut: true,
          sessionsRevoked: 0,
          activeShiftPreserved: false,
          activeShiftId: null,
        };
      }
      throw new Error(`Unexpected request: ${request.path}`);
    },
  };
  const service = new HttpAuthService(transport, storage, config);

  const pendingRefresh = service.refresh();
  await Promise.resolve();
  await service.logout({ activeShiftHandling: 'none' });
  resolveRefresh(refreshedSession());

  await assert.rejects(pendingRefresh, (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'AUTH_SESSION_INVALIDATED');
    return true;
  });
  assert.equal(await storage.load(), null);
  assert.deepEqual(
    calls.map((call) => call.path),
    ['/api/v1/auth/refresh', '/api/v1/auth/logout'],
  );
});

const expectPendingContract = async (operation, serviceName) => {
  await assert.rejects(operation(), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.kind, 'configuration');
    assert.equal(error.code, 'HTTP_CONTRACT_NOT_CONNECTED');
    assert.equal(error.details.service, serviceName);
    assert.equal(error.details.baseUrl, config.baseUrl);
    return true;
  });
};

test('unconnected Driver and Admin HTTP services remain explicit contract placeholders', async () => {
  await expectPendingContract(
    () => new HttpDriverService(config).getBootstrapState(),
    'DriverService',
  );
  await expectPendingContract(
    () => new HttpAdminUsersService(config).list(),
    'AdminUsersService',
  );
});

test('HTTP access monitoring clears deleted credentials and preserves the deletion reason', async () => {
  const storage = new TestSessionStorage();
  storage.session = storedSession();
  storage.challenge = { passwordChangeToken: 'old', passwordChangeTokenExpiresAt: '2027-01-01' };
  const deleted = new ApiError({ kind: 'unauthorized', code: 'USER_DELETED', status: 401 });
  const transport = new RecordingTransport([deleted]);
  const service = new HttpAuthService(transport, storage, config);
  assert.equal(service.accessPollingIntervalMs, 15_000);
  await assert.rejects(() => service.checkAccess(), (e) => e === deleted);
  assert.equal(storage.session, null);
  assert.equal(storage.challenge, null);
});

test('HTTP access monitoring preserves credentials on network failure', async () => {
  const storage = new TestSessionStorage();
  storage.session = storedSession();
  const network = new ApiError({ kind: 'network', code: 'NETWORK_ERROR' });
  const service = new HttpAuthService(new RecordingTransport([network]), storage, config);
  await assert.rejects(() => service.checkAccess(), (e) => e === network);
  assert.ok(storage.session);
});

test('HTTP deleted refresh is remembered for the foreground monitor and cold restore keeps the reason', async () => {
  const deleted = new ApiError({ kind: 'unauthorized', code: 'USER_DELETED', status: 401 });
  const storage = new TestSessionStorage();
  storage.session = storedSession();
  const service = new HttpAuthService(new RecordingTransport([deleted]), storage, config);
  await assert.rejects(() => service.refresh(), (e) => e === deleted);
  assert.equal(storage.session, null);
  await assert.rejects(() => service.checkAccess(), (e) => e === deleted);
  storage.session = storedSession();
  const restored = new HttpAuthService(new RecordingTransport([deleted]), storage, config);
  await assert.rejects(() => restored.restoreSession(), (e) => e === deleted);
  assert.equal(storage.session, null);
});

test('HTTP deletion during pending first login clears the challenge', async () => {
  const storage = new TestSessionStorage();
  storage.challenge = { passwordChangeToken: 'old', passwordChangeTokenExpiresAt: '2027-01-01' };
  const deleted = new ApiError({ kind: 'unauthorized', code: 'USER_DELETED', status: 401 });
  const service = new HttpAuthService(new RecordingTransport([deleted]), storage, config);
  await assert.rejects(() => service.completeFirstLogin({ newPassword: 'new-password', device: mobileInput().device }),
    (e) => e === deleted);
  assert.equal(storage.challenge, null);
  assert.equal(storage.session, null);
});

test('an old HTTP access check cannot clear a newly signed-in account', async () => {
  const storage = new TestSessionStorage();
  storage.session = storedSession();
  let rejectOld;
  const pending = new Promise((resolve, reject) => { rejectOld = reject; });
  const transport = new RecordingTransport([pending, authenticatedLogin(), makeUser()]);
  const service = new HttpAuthService(transport, storage, config);
  const oldCheck = service.checkAccess();
  await new Promise((resolve) => setImmediate(resolve));
  await service.login(mobileInput());
  rejectOld(new ApiError({ kind: 'unauthorized', code: 'USER_DELETED', status: 401 }));
  await assert.rejects(() => oldCheck, (e) => e.code === 'USER_DELETED');
  assert.equal(storage.session.accessToken, 'fake-access-token');
  // The old deletion was not remembered against the new account.
  transport.responses.push(makeUser());
  await service.checkAccess();
});
