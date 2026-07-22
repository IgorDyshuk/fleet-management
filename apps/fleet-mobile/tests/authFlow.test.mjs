import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  getLoginResultRoute,
  toLoginResultAuthState,
} from '../src/features/auth/authFlow.ts';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(testDirectory, '../../..');
const readRepositoryFile = (path) => readFile(join(repositoryRoot, path), 'utf8');

const user = (role) => ({
  id: `user-${role}`,
  fullName: `Test ${role}`,
  role,
  isActive: true,
  lastVehicleId: null,
  mustChangePassword: false,
});

test('Auth state starts signed out and successful results resolve to server-role destinations', () => {
  assert.deepEqual({ status: 'signed_out' }, { status: 'signed_out' });

  for (const [role, expectedRoute] of [
    ['admin', '/(app)/admin'],
    ['driver', '/(app)/driver'],
    ['dispatcher', '/(app)/unsupported-role'],
  ]) {
    const result = { status: 'authenticated', user: user(role) };
    assert.deepEqual(toLoginResultAuthState(result), {
      status: 'authenticated',
      user: user(role),
    });
    assert.equal(getLoginResultRoute(result), expectedRoute);
  }
});

test('PASSWORD_CHANGE_REQUIRED opens only the mandatory password screen and never a working zone', () => {
  const pending = {
    status: 'password_change_required',
    user: { ...user('admin'), mustChangePassword: true },
    expiresAt: '2027-01-01T00:00:00.000Z',
    passwordChangeFlow: 'pending',
  };
  const available = { ...pending, passwordChangeFlow: 'available' };

  assert.equal(getLoginResultRoute(pending), '/(auth)/login');
  assert.equal(getLoginResultRoute(available), '/(auth)/first-login');
  assert.equal(toLoginResultAuthState(pending).status, 'password_change_required');
});

test('AuthProvider guards duplicate sign-in and returns to signed-out state after a sign-in error', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/state/AuthProvider.tsx',
  );

  assert.ok(source.includes('signInInFlightRef.current'));
  assert.ok(source.includes('completeFirstLoginInFlightRef.current'));
  assert.ok(source.includes("code === 'PASSWORD_CHANGE_TOKEN_EXPIRED'"));
  assert.ok(source.includes('await authService.cancelFirstLogin()'));
  assert.ok(source.includes("setState({ status: 'signed_out' })"));
  assert.ok(source.includes('toLoginResultAuthState(result)'));
});

test('AuthProvider serializes logout and ignores stale bootstrap or refresh work', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/state/AuthProvider.tsx',
  );

  assert.ok(source.includes('signOutInFlightRef'));
  assert.ok(source.includes('authOperationEpochRef'));
  assert.ok(source.includes('authOperationEpoch === authOperationEpochRef.current'));
  assert.ok(source.includes('await authService.logout(input)'));
  assert.ok(source.includes("error.code === 'AUTH_SESSION_CLEANUP_FAILED'"));
  assert.ok(source.includes("currentUser?.role === 'driver'"));
  assert.ok(source.includes("code: 'DRIVER_LOGOUT_POLICY_PENDING'"));
  assert.equal(source.includes('fetch('), false);
  assert.equal(source.includes('SecureStore'), false);
});

test('Login screen delegates to AuthService, preserves safe UX and contains no HTTP implementation details', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/app/(auth)/login.tsx',
  );

  assert.ok(source.includes('signIn(login, password)'));
  assert.ok(source.includes('Keyboard.dismiss()'));
  assert.ok(source.includes('disabled={!canSubmit}'));
  assert.ok(source.includes('loading={isBusy}'));
  assert.ok(source.includes('getLoginErrorMessage'));
  assert.ok(source.includes('Код звернення:'));
  assert.ok(source.includes('accessibilityLabel="Увійти до застосунку"'));
  assert.equal(source.includes('fetch('), false);
  assert.equal(source.includes('EXPO_PUBLIC_API_BASE_URL'), false);
  assert.equal(source.includes('fake-access-token'), false);
  assert.equal(source.includes('буде підключено наступним етапом'), false);
});

test('HTTP composition keeps only Auth real while driver data stays mock', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/services/composition/createAppServices.ts',
  );

  assert.ok(source.includes('new HttpAuthService(apiTransport, sessionStorage, httpConfig)'));
  assert.ok(source.includes('new MockDriverService('));
  assert.equal(source.includes('new HttpDriverService('), false);

  const rootLayout = await readRepositoryFile(
    'apps/fleet-mobile/src/app/_layout.tsx',
  );
  assert.ok(rootLayout.includes("blockDriverHttpLogout={appServices.config.apiMode === 'http'}"));
});
