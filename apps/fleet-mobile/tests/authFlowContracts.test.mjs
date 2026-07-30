import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  validateNewPassword,
} from '../src/features/auth/passwordPolicy.ts';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(testDirectory, '../../..');
const readRepositoryFile = (path) => readFile(join(repositoryRoot, path), 'utf8');

test('password policy requires 8 to 128 matching characters', () => {
  assert.equal(MIN_PASSWORD_LENGTH, 8);
  assert.equal(MAX_PASSWORD_LENGTH, 128);
  assert.equal(validateNewPassword('1234567', '1234567').isValid, false);
  assert.equal(validateNewPassword('12345678', '12345678').isValid, true);
  assert.equal(
    validateNewPassword('PermanentPass2026!', 'different-password').isValid,
    false,
  );
  assert.equal(
    validateNewPassword('PermanentPass2026!', 'PermanentPass2026!').isValid,
    true,
  );
  assert.equal(validateNewPassword('x'.repeat(129), 'x'.repeat(129)).isValid, false);
});

test('login screen has credentials form and mock hints only behind a dev guard', async () => {
  const login = await readRepositoryFile(
    'apps/fleet-mobile/src/app/(auth)/login.tsx',
  );

  assert.ok(login.includes('Телефон або службовий логін'));
  assert.ok(login.includes('+380… або admin.fleet'));
  assert.ok(login.includes('parseUkrainianPhoneInput'));
  assert.ok(login.includes('formatUkrainianPhone'));
  assert.ok(login.includes('isPhoneCandidate'));
  assert.ok(login.includes("parsed.error === 'overflow'"));
  assert.ok(login.includes('admin.fleet'));
  assert.equal(login.includes('keyboardType="phone-pad"'), false);
  assert.ok(login.includes('label="Пароль"'));
  assert.ok(login.includes('password'));
  assert.ok(login.includes('loading={isBusy}'));
  assert.ok(login.includes("error.code === 'INVALID_CREDENTIALS'"));
  assert.ok(login.includes('Перевірте логін і пароль'));
  assert.ok(login.includes('__DEV__ && demoAccounts.length > 0'));
  assert.ok(login.includes('fillDemoCredentials'));
  assert.ok(login.includes('resetDemoScenario'));
  assert.ok(login.includes('Скинути demo-сценарій першого входу'));
  assert.equal(login.includes('signInDemo'), false);
  assert.equal(login.includes('Зареєструватися'), false);
  assert.equal(login.includes('Відновити пароль'), false);
});

test('first-login screen enforces password change, safe errors and a return to Login', async () => {
  const firstLogin = await readRepositoryFile(
    'apps/fleet-mobile/src/app/(auth)/first-login.tsx',
  );

  assert.ok(firstLogin.includes('getAuthUserDisplayName(state.user)'));
  assert.ok(firstLogin.includes('Новий пароль'));
  assert.ok(firstLogin.includes('Підтвердження пароля'));
  assert.ok(firstLogin.includes('validateNewPassword(password, confirmation)'));
  assert.ok(firstLogin.includes('PASSWORD_CHANGE_TOKEN_EXPIRED'));
  assert.ok(firstLogin.includes('PASSWORD_CHANGE_TOKEN_INVALID'));
  assert.ok(firstLogin.includes('Термін дії тимчасового входу завершився. Увійдіть ще раз.'));
  assert.ok(firstLogin.includes('() => setExpiredChallenge(expiresAt)'));
  assert.ok(firstLogin.includes('disabled={!validation.isValid}'));
  assert.ok(firstLogin.includes('completeFirstLogin(password)'));
  assert.ok(firstLogin.includes('returnToLogin()'));
  assert.equal(firstLogin.includes('passwordChangeToken'), false);
  assert.equal(firstLogin.includes('EXPO_PUBLIC_API_BASE_URL'), false);
  assert.equal(firstLogin.includes('fetch('), false);
});

test('session AuthUser and worker-management DTO stay separate during onboarding preparation', async () => {
  const shared = await readRepositoryFile('packages/shared/src/index.ts');

  assert.ok(shared.includes('export interface AuthUser'));
  assert.ok(shared.includes('firstName: string | null'));
  assert.ok(shared.includes('lastName: string | null'));
  assert.ok(shared.includes('profileCompleted: boolean'));
  assert.ok(shared.includes('export interface WorkerDto'));
  assert.ok(shared.includes('fullName: string'));
  assert.equal(shared.includes('interface AuthUser extends FleetUser'), false);
  assert.ok(shared.includes('getAuthUserDisplayName'));
});

test('native session and installation identity use independent SecureStore keys', async () => {
  const [
    sessionStorage,
    deviceIdentity,
    persistentIdentity,
    appConfig,
    packageJson,
  ] = await Promise.all([
    readRepositoryFile(
      'apps/fleet-mobile/src/services/storage/authSecureStorage.ts',
    ),
    readRepositoryFile(
      'apps/fleet-mobile/src/services/device/expoDeviceIdentity.ts',
    ),
    readRepositoryFile(
      'apps/fleet-mobile/src/services/device/persistentDeviceIdentity.ts',
    ),
    readRepositoryFile('apps/fleet-mobile/app.json'),
    readRepositoryFile('apps/fleet-mobile/package.json'),
  ]);

  assert.ok(sessionStorage.includes("'project-fleet.auth-session.v1'"));
  assert.ok(sessionStorage.includes("'project-fleet.first-login-challenge.v1'"));
  assert.ok(sessionStorage.includes('schemaVersion'));
  assert.ok(persistentIdentity.includes("'project-fleet.installation-id.v1'"));
  assert.ok(deviceIdentity.includes('Crypto.randomUUID()'));
  assert.ok(persistentIdentity.includes('this.installationIdPromise ??='));
  assert.ok(appConfig.includes('expo-secure-store'));
  assert.ok(packageJson.includes('expo-secure-store'));
  assert.ok(packageJson.includes('expo-crypto'));
});

test('dispatcher and administrator receive fixed mobile destinations from server roles', async () => {
  const [routes, admin, unsupported] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/navigation/authRoutes.ts'),
    readRepositoryFile('apps/fleet-mobile/src/app/(app)/admin.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/app/(app)/unsupported-role.tsx'),
  ]);

  assert.ok(routes.includes("driver: '/(app)/driver'"));
  assert.ok(routes.includes("logist: '/(app)/logist'"));
  assert.ok(routes.includes("admin: '/(app)/admin'"));
  assert.ok(routes.includes("dispatcher: '/(app)/dispatcher'"));
  assert.ok(admin.includes('Мобільні'));
  assert.ok(unsupported.includes('Ця роль працює у веб-кабінеті'));
  assert.ok(unsupported.includes('не перемикається вручну'));
});
