import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError } from '@project-fleet/api-client';

import {
  MockAuthService,
  mockDemoAccounts,
} from '../src/services/auth/mockAuthService.ts';
import { MemorySessionStorage } from '../src/services/storage/memorySessionStorage.ts';

const device = {
  installationId: 'test-installation',
  platform: 'ios',
  appVersion: '1.0.0',
  buildNumber: '1',
};

const driverAccount = mockDemoAccounts.find((account) => account.role === 'driver');
const firstLoginAccount = mockDemoAccounts.find(
  (account) => account.mustChangePassword,
);
const completedAdminAccount = mockDemoAccounts.find(
  (account) => account.role === 'admin' && !account.mustChangePassword,
);

if (!driverAccount || !firstLoginAccount || !completedAdminAccount) {
  throw new Error('Driver and administrator mock accounts are required for auth tests.');
}

test('AuthService returns a token-free authenticated result and stores credentials privately', async () => {
  const storage = new MemorySessionStorage();
  const service = new MockAuthService(storage);

  const result = await service.login({
    login: driverAccount.login,
    password: driverAccount.password,
    device,
  });

  assert.equal(result.status, 'authenticated');
  assert.equal(result.user.id, driverAccount.userId);
  assert.equal('accessToken' in result, false);
  assert.equal('refreshToken' in result, false);

  const storedSession = await storage.load();
  assert.match(storedSession?.accessToken ?? '', /^mock-access:/);
  assert.match(storedSession?.refreshToken ?? '', /^mock-refresh:/);
});

test('AuthService restores an authenticated user without exposing its stored session', async () => {
  const storage = new MemorySessionStorage();
  const firstService = new MockAuthService(storage);
  await firstService.login({
    login: driverAccount.login,
    password: driverAccount.password,
    device,
  });

  const restored = await new MockAuthService(storage).restoreSession();

  assert.equal(restored?.id, driverAccount.userId);
  assert.equal('accessToken' in (restored ?? {}), false);
  assert.equal('refreshToken' in (restored ?? {}), false);
});

test('AuthService rejects invalid credentials with a structured error', async () => {
  const service = new MockAuthService(new MemorySessionStorage());

  await assert.rejects(
    service.login({
      login: driverAccount.login,
      password: 'incorrect-password',
      device,
    }),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.kind, 'unauthorized');
      assert.equal(error.code, 'INVALID_CREDENTIALS');
      assert.equal(error.status, 401);
      assert.equal(error.retryable, false);
      return true;
    },
  );
});

test('AuthService logout clears the private session and leaves no restorable user', async () => {
  const storage = new MemorySessionStorage();
  const service = new MockAuthService(storage);
  await service.login({
    login: driverAccount.login,
    password: driverAccount.password,
    device,
  });

  const result = await service.logout({ activeShiftHandling: 'none' });

  assert.equal(result.loggedOut, true);
  assert.equal(result.activeShiftPreserved, false);
  assert.equal(await storage.load(), null);
  assert.equal(await service.restoreSession(), null);
});

test('AuthService blocks a temporary-password account until password change succeeds', async () => {
  const storage = new MemorySessionStorage();
  const service = new MockAuthService(storage);

  const loginResult = await service.login({
    login: firstLoginAccount.login,
    password: firstLoginAccount.password,
    device,
  });

  assert.equal(loginResult.status, 'password_change_required');
  assert.equal(loginResult.user.id, firstLoginAccount.userId);
  assert.equal(loginResult.user.mustChangePassword, true);
  assert.equal(await storage.load(), null);

  const user = await service.completeFirstLogin({
    newPassword: 'PermanentPass2026!',
  });

  assert.equal(user.id, firstLoginAccount.userId);
  assert.equal(user.mustChangePassword, false);
  assert.equal(user.role, 'admin');
  assert.equal(user.profileCompleted, false);
  assert.equal(user.firstName, null);
  assert.equal(user.lastName, null);
  assert.equal(user.phone, null);
  assert.equal(user.email, null);
  assert.match((await storage.load())?.accessToken ?? '', /^mock-access:/);
});

test('AuthService keeps worker profiles completed and independent from admin onboarding', async () => {
  const service = new MockAuthService(new MemorySessionStorage());

  for (const role of ['driver', 'logist', 'dispatcher']) {
    const account = mockDemoAccounts.find((candidate) => candidate.role === role);
    if (!account) {
      throw new Error(`${role} mock account is required.`);
    }

    const result = await service.login({
      login: account.login,
      password: account.password,
      device,
    });

    assert.equal(result.status, 'authenticated');
    assert.equal(result.user.profileCompleted, true);
    assert.equal(result.user.firstName === null, false);
    assert.equal(result.user.lastName === null, false);
    assert.equal(result.user.phone === null, false);
  }
});

test('AuthService completes the pending administrator profile and persists it for the active session', async () => {
  const storage = new MemorySessionStorage();
  const service = new MockAuthService(storage);

  await service.login({
    login: firstLoginAccount.login,
    password: firstLoginAccount.password,
    device,
  });
  const pendingAdmin = await service.completeFirstLogin({
    newPassword: 'PermanentPass2026!',
  });

  const completed = await service.completeProfile({
    firstName: 'Олексій',
    lastName: 'Ткаченко',
    phone: '+380671112205',
    email: null,
  });

  assert.equal(pendingAdmin.profileCompleted, false);
  assert.equal(completed.profileCompleted, true);
  assert.equal(completed.firstName, 'Олексій');
  assert.equal(completed.lastName, 'Ткаченко');
  assert.equal(completed.phone, '+380671112205');
  assert.equal(completed.email, null);
  assert.equal(completed.version, pendingAdmin.version + 1);
  assert.deepEqual(await service.getMe(), completed);
});

test('completed administrator loses bootstrap login and uses the saved phone for later sign-in', async () => {
  const storage = new MemorySessionStorage();
  const service = new MockAuthService(storage);
  const permanentPassword = 'PermanentPass2026!';
  const phone = '+380671112205';

  await service.login({
    login: firstLoginAccount.login,
    password: firstLoginAccount.password,
    device,
  });
  await service.completeFirstLogin({ newPassword: permanentPassword });
  await service.completeProfile({
    firstName: 'Олексій',
    lastName: 'Ткаченко',
    phone,
    email: null,
  });
  await service.logout({ activeShiftHandling: 'none' });

  await assert.rejects(
    service.login({
      login: firstLoginAccount.login,
      password: permanentPassword,
      device,
    }),
    (error) => error instanceof ApiError && error.code === 'INVALID_CREDENTIALS',
  );

  const result = await service.login({
    login: phone,
    password: permanentPassword,
    device,
  });
  assert.equal(result.status, 'authenticated');
  assert.equal(result.user.profileCompleted, true);
  assert.equal(result.user.phone, phone);
});

test('demo reset restores the original bootstrap-admin credentials and clears the session', async () => {
  const storage = new MemorySessionStorage();
  const service = new MockAuthService(storage);

  await service.login({
    login: firstLoginAccount.login,
    password: firstLoginAccount.password,
    device,
  });
  await service.completeFirstLogin({ newPassword: 'PermanentPass2026!' });
  await service.completeProfile({
    firstName: 'Олексій',
    lastName: 'Ткаченко',
    phone: '+380671112205',
    email: null,
  });

  await service.resetDemoScenario();

  assert.equal(await storage.load(), null);
  const resetLogin = await service.login({
    login: firstLoginAccount.login,
    password: firstLoginAccount.password,
    device,
  });
  assert.equal(resetLogin.status, 'password_change_required');
});

test('AuthService retains an incomplete administrator through mock refresh and session restore', async () => {
  const storage = new MemorySessionStorage();
  const service = new MockAuthService(storage);
  await service.login({
    login: firstLoginAccount.login,
    password: firstLoginAccount.password,
    device,
  });
  const afterPasswordChange = await service.completeFirstLogin({
    newPassword: 'PermanentPass2026!',
  });
  const refreshed = await service.refresh();
  const restored = await new MockAuthService(storage).restoreSession();

  assert.equal(afterPasswordChange.profileCompleted, false);
  assert.equal(refreshed.profileCompleted, false);
  assert.equal(restored?.profileCompleted, false);
  assert.equal(restored?.role, 'admin');
});

test('AuthService validates required administrator profile fields and preserves optional email', async () => {
  const service = new MockAuthService(new MemorySessionStorage());
  await service.login({
    login: firstLoginAccount.login,
    password: firstLoginAccount.password,
    device,
  });
  await service.completeFirstLogin({ newPassword: 'PermanentPass2026!' });

  await assert.rejects(
    service.completeProfile({
      firstName: 'Олексій',
      lastName: '',
      phone: '+380671112205',
      email: 'ignored@example.test',
    }),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, 'PROFILE_REQUIRED_FIELDS_MISSING');
      assert.equal(error.kind, 'validation');
      return true;
    },
  );

  const completed = await service.completeProfile({
    firstName: 'Олексій',
    lastName: 'Ткаченко',
    phone: '+380671112205',
    email: 'oleksii@example.test',
  });
  assert.equal(completed.email, 'oleksii@example.test');
});

test('completed administrator mock account exposes the finalized profile', async () => {
  const service = new MockAuthService(new MemorySessionStorage());
  const result = await service.login({
    login: completedAdminAccount.login,
    password: completedAdminAccount.password,
    device,
  });

  assert.equal(result.status, 'authenticated');
  assert.equal(result.user.role, 'admin');
  assert.equal(result.user.profileCompleted, true);
  assert.equal(result.user.firstName, 'Ірина');
  assert.equal(result.user.lastName, 'Бондаренко');
  assert.equal(result.user.phone, '+380671112203');
});

test('AuthService rejects an expired first-login challenge without creating a session', async () => {
  let now = Date.UTC(2026, 6, 20, 10, 0, 0);
  const storage = new MemorySessionStorage();
  const service = new MockAuthService(storage, () => now);

  const loginResult = await service.login({
    login: firstLoginAccount.login,
    password: firstLoginAccount.password,
    device,
  });
  assert.equal(loginResult.status, 'password_change_required');

  now += 15 * 60 * 1_000;
  await assert.rejects(
    service.completeFirstLogin({ newPassword: 'PermanentPass2026!' }),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, 'PASSWORD_CHANGE_TOKEN_EXPIRED');
      assert.equal(error.status, 401);
      return true;
    },
  );
  assert.equal(await storage.load(), null);
});
