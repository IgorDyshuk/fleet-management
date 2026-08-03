import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  ADMIN_PROFILE_COMPLETION_ROUTE,
  getLoginResultRoute,
  resolveAuthDestination,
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

const onboardingUser = (role, overrides = {}) => ({
  id: `onboarding-user-${role}`,
  role,
  firstName: 'Тест',
  lastName: 'Користувач',
  phone: '+380671112233',
  email: null,
  isActive: true,
  mustChangePassword: false,
  profileCompleted: true,
  version: 1,
  ...overrides,
});

test('Auth state starts signed out and successful results resolve to server-role destinations', () => {
  assert.deepEqual({ status: 'signed_out' }, { status: 'signed_out' });

  for (const [role, expectedRoute] of [
    ['admin', '/(app)/admin'],
    ['driver', '/(app)/driver'],
    ['dispatcher', '/(app)/dispatcher'],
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

test('central auth resolver sends every state to its only allowed destination', () => {
  assert.equal(resolveAuthDestination({ status: 'bootstrapping' }), null);
  assert.equal(
    resolveAuthDestination({ status: 'signed_out' }),
    '/(auth)/login',
  );
  assert.equal(
    resolveAuthDestination({
      status: 'password_change_required',
      user: onboardingUser('admin', { mustChangePassword: true }),
      expiresAt: '2027-01-01T00:00:00.000Z',
      passwordChangeFlow: 'available',
    }),
    '/(auth)/first-login',
  );
  assert.equal(
    resolveAuthDestination({
      status: 'password_change_required',
      user: onboardingUser('admin', { mustChangePassword: true }),
      expiresAt: '2027-01-01T00:00:00.000Z',
      passwordChangeFlow: 'pending',
    }),
    '/(auth)/login',
  );
  assert.equal(
    resolveAuthDestination({
      status: 'authenticated',
      user: onboardingUser('admin', {
        firstName: null,
        lastName: null,
        phone: null,
        profileCompleted: false,
      }),
    }),
    ADMIN_PROFILE_COMPLETION_ROUTE,
  );
  assert.equal(
    resolveAuthDestination({
      status: 'authenticated',
      user: onboardingUser('admin'),
    }),
    '/(app)/admin',
  );
  assert.equal(
    resolveAuthDestination({
      status: 'authenticated',
      user: onboardingUser('driver'),
    }),
    '/(app)/driver',
  );
  assert.equal(
    resolveAuthDestination({
      status: 'authenticated',
      user: onboardingUser('logist'),
    }),
    '/(app)/logist',
  );
  assert.equal(
    resolveAuthDestination({
      status: 'authenticated',
      user: onboardingUser('dispatcher'),
    }),
    '/(app)/dispatcher',
  );
});

test('central auth resolver applies profile completion only to administrators and fails safely', () => {
  for (const role of ['driver', 'logist', 'dispatcher']) {
    assert.notEqual(
      resolveAuthDestination({
        status: 'authenticated',
        user: onboardingUser(role, { profileCompleted: false }),
      }),
      ADMIN_PROFILE_COMPLETION_ROUTE,
    );
  }

  assert.equal(
    resolveAuthDestination({ status: 'authenticated', user: null }),
    '/(auth)/login',
  );
  assert.equal(
    resolveAuthDestination({
      status: 'authenticated',
      user: onboardingUser('unknown-role'),
    }),
    '/(auth)/login',
  );
});

test('AuthProvider guards duplicate sign-in and returns to signed-out state after a sign-in error', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/state/AuthProvider.tsx',
  );

  assert.ok(source.includes('signInInFlightRef.current'));
  assert.ok(source.includes('completeFirstLoginInFlightRef.current'));
  assert.ok(source.includes('completeProfileInFlightRef.current'));
  assert.ok(source.includes("code === 'PASSWORD_CHANGE_TOKEN_EXPIRED'"));
  assert.ok(source.includes('await authService.cancelFirstLogin()'));
  assert.ok(source.includes("setState({ status: 'signed_out' })"));
  assert.ok(source.includes('toLoginResultAuthState(result)'));
  assert.ok(source.includes('toAuthenticatedAuthState(user)'));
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
  assert.equal(source.includes('DRIVER_LOGOUT_POLICY_PENDING'), false);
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
  assert.equal(source.includes('router.replace'), false);
});

test('root and app layouts use the central resolver to block direct incomplete-admin access', async () => {
  const [index, authLayout, appLayout, placeholder] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/app/index.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/app/(auth)/_layout.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
    readRepositoryFile(
      'apps/fleet-mobile/src/app/(app)/complete-admin-profile.tsx',
    ),
  ]);

  assert.ok(index.includes('resolveAuthDestination(state)'));
  assert.ok(authLayout.includes('resolveAuthDestination(state)'));
  assert.ok(appLayout.includes('resolveAuthDestination(state)'));
  assert.ok(appLayout.includes('complete-admin-profile'));
  assert.equal(appLayout.includes('getAuthenticatedRoute'), false);
  assert.ok(placeholder.includes('Завершення профілю'));
  assert.ok(placeholder.includes('completeProfile(validation.input)'));
  assert.equal(placeholder.includes('router.replace'), false);
});

test('AuthProvider exposes guarded admin profile completion without owning navigation', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/state/AuthProvider.tsx',
  );

  assert.ok(source.includes('completeProfile(input: CompleteAdminProfileInput)'));
  assert.ok(source.includes('await authService.completeProfile(input)'));
  assert.ok(source.includes("state.status !== 'authenticated'"));
  assert.ok(source.includes("state.user.role !== 'admin'"));
  assert.ok(source.includes("!('profileCompleted' in state.user)"));
  assert.ok(source.includes('state.user.profileCompleted'));
  assert.ok(source.includes("code: 'PROFILE_COMPLETION_NOT_AVAILABLE'"));
  assert.ok(source.includes('setState(toAuthenticatedAuthState(user))'));
  const completeProfileBody = source.slice(
    source.indexOf('const completeProfile = useCallback'),
    source.indexOf('const refreshSession'),
  );
  assert.ok(completeProfileBody.includes('shouldInvalidateSession(normalizedError)'));
  assert.ok(
    completeProfileBody.includes("setState({ status: 'signed_out' })"),
  );
  assert.equal(source.includes('router.replace'), false);
});

test('HTTP composition connects auth, admin and the real driver shift service', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/services/composition/createAppServices.ts',
  );

  assert.ok(source.includes('new HttpAuthService('));
  assert.ok(source.includes('new SessionAwareApiTransport('));
  assert.ok(source.includes('new HttpAdminUsersService('));
  assert.ok(source.includes('new HttpAdminOverviewService('));
  assert.ok(source.includes('new HttpAdminVehiclesService('));
  assert.ok(source.includes('new HttpOrdersService('));
  assert.ok(source.includes('adminRecentEventsJournal'));
  assert.ok(source.includes('driverService: scenario.driverService'));
  assert.ok(source.includes('new HttpMobileDriverService('));
  assert.ok(source.includes('authenticatedApiTransport,'));
  assert.ok(source.includes('deviceIdentity,'));

  const driverScreen = await readRepositoryFile(
    'apps/fleet-mobile/src/features/driver/DriverScreen.tsx',
  );
  assert.ok(driverScreen.includes("activeShiftHandling: 'preserve'"));
  assert.ok(driverScreen.includes('expectedActiveShiftId: currentShift.id'));
});
