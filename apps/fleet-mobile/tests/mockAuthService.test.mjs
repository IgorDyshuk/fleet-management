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

if (!driverAccount || !firstLoginAccount) {
  throw new Error('Driver and first-login mock accounts are required for auth tests.');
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
  assert.match((await storage.load())?.accessToken ?? '', /^mock-access:/);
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
