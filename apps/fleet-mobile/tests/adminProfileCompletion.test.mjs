import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { ApiError } from '@project-fleet/api-client';

import {
  getAdminProfileInitialValues,
  validateAdminProfileForm,
} from '../src/features/auth/adminProfileCompletion.ts';
import {
  MockAuthService,
  mockDemoAccounts,
} from '../src/services/auth/mockAuthService.ts';
import { MemorySessionStorage } from '../src/services/storage/memorySessionStorage.ts';
import { resolveAuthDestination } from '../src/features/auth/authFlow.ts';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(testDirectory, '../../..');
const readRepositoryFile = (path) => readFile(join(repositoryRoot, path), 'utf8');

const firstLoginAdmin = mockDemoAccounts.find(
  (account) => account.role === 'admin' && account.mustChangePassword,
);
const driverAccount = mockDemoAccounts.find((account) => account.role === 'driver');

if (!firstLoginAdmin || !driverAccount) {
  throw new Error('Admin and driver mock accounts are required.');
}

const device = {
  installationId: 'admin-profile-test-installation',
  platform: 'ios',
  appVersion: '1.0.0',
  buildNumber: '1',
};

const validForm = {
  firstName: 'Олексій',
  lastName: 'Ткаченко',
  phone: '+380671234567',
  email: 'admin@example.test',
};

test('admin profile initial values use onboarding AuthUser fields and map null to empty strings', () => {
  assert.deepEqual(getAdminProfileInitialValues(null), {
    firstName: '',
    lastName: '',
    phone: '',
    email: '',
  });

  assert.deepEqual(
    getAdminProfileInitialValues({
      id: 'admin-1',
      role: 'admin',
      firstName: null,
      lastName: 'Бондаренко',
      phone: null,
      email: 'admin@example.test',
      isActive: true,
      mustChangePassword: false,
      profileCompleted: false,
      version: 1,
    }),
    {
      firstName: '',
      lastName: 'Бондаренко',
      phone: '',
      email: 'admin@example.test',
    },
  );
});

test('admin profile validation requires first name, last name and phone', () => {
  const validation = validateAdminProfileForm({
    firstName: '   ',
    lastName: '',
    phone: '',
    email: '',
  });

  assert.equal(validation.isValid, false);
  assert.equal(validation.errors.firstName, 'Вкажіть ім’я');
  assert.equal(validation.errors.lastName, 'Вкажіть прізвище');
  assert.equal(validation.errors.phone, 'Вкажіть номер телефону');
});

test('admin profile validation keeps email optional and sends empty email as null', () => {
  const validation = validateAdminProfileForm({
    ...validForm,
    email: '   ',
  });

  assert.equal(validation.isValid, true);
  assert.deepEqual(validation.input, {
    firstName: 'Олексій',
    lastName: 'Ткаченко',
    phone: '+380671234567',
    email: null,
  });
});

test('admin profile validation trims names and lowercases non-empty email', () => {
  const validation = validateAdminProfileForm({
    firstName: '  Олексій ',
    lastName: ' Ткаченко  ',
    phone: ' +380671234567 ',
    email: ' ADMIN@EXAMPLE.TEST ',
  });

  assert.equal(validation.isValid, true);
  assert.deepEqual(validation.input, {
    firstName: 'Олексій',
    lastName: 'Ткаченко',
    phone: '+380671234567',
    email: 'admin@example.test',
  });
});

test('admin profile validation accepts Ukrainian local and E.164 values and rejects incomplete or invalid values', () => {
  assert.equal(validateAdminProfileForm(validForm).isValid, true);

  for (const phone of ['380671234567', '0671234567', '+38067abc4567', '067123456']) {
    const validation = validateAdminProfileForm({ ...validForm, phone });
    if (phone === '380671234567' || phone === '0671234567') {
      assert.equal(validation.isValid, true);
      assert.equal(validation.input.phone, '+380671234567');
    } else {
      assert.equal(validation.isValid, false);
      assert.equal(validation.errors.phone, 'Вкажіть номер у форматі +380671234567');
    }
  }
});

test('admin profile validation rejects invalid email only when email is filled', () => {
  const validation = validateAdminProfileForm({
    ...validForm,
    email: 'admin-at-example',
  });

  assert.equal(validation.isValid, false);
  assert.equal(validation.errors.email, 'Вкажіть коректний email');
});

test('admin profile screen renders four fields, prevents invalid submit and keeps values after errors', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/app/(app)/complete-admin-profile.tsx',
  );

  for (const label of [
    'Ім’я',
    'Прізвище',
    'Номер телефону',
    'Email — необов’язково',
  ]) {
    assert.ok(source.includes(label));
  }

  assert.ok(source.includes('validateAdminProfileForm(form)'));
  assert.ok(source.includes('if (!validation.isValid)'));
  assert.ok(source.includes('setFieldErrors(validation.errors)'));
  assert.ok(source.includes('return;'));
  assert.ok(source.includes('completeProfile(validation.input)'));
  assert.ok(source.includes('disabled={isBusy}'));
  assert.ok(source.includes('loading={isBusy}'));
  assert.ok(source.includes('if (isBusy)'));
  assert.ok(source.includes('UkrainianPhoneInput'));
  assert.ok(source.includes('KeyboardAvoidingView'));
  assert.ok(source.includes('keyboardShouldPersistTaps="handled"'));
  assert.ok(source.includes('setForm((current) => ({ ...current, [field]: value }))'));
  assert.ok(source.includes('delete next[field]'));
  assert.equal(source.includes('router.replace'), false);
});

test('mock completeProfile updates AuthUser and resolver sends completed admin to admin route', async () => {
  const service = new MockAuthService(new MemorySessionStorage());

  await service.login({
    login: firstLoginAdmin.login,
    password: firstLoginAdmin.password,
    device,
  });
  const pendingAdmin = await service.completeFirstLogin({
    newPassword: 'PermanentPass2026!',
  });
  const completed = await service.completeProfile({
    firstName: ' Олексій ',
    lastName: ' Ткаченко ',
    phone: '+380671234567',
    email: null,
  });

  assert.equal(pendingAdmin.profileCompleted, false);
  assert.equal(completed.profileCompleted, true);
  assert.equal(completed.version, pendingAdmin.version + 1);
  assert.deepEqual(await service.refresh(), completed);
  assert.equal((await service.restoreSession())?.profileCompleted, true);
  assert.equal(
    resolveAuthDestination({ status: 'authenticated', user: completed }),
    '/(app)/admin',
  );
});

test('mock completeProfile call errors preserve the active session', async () => {
  const service = new MockAuthService(new MemorySessionStorage());

  await service.login({
    login: firstLoginAdmin.login,
    password: firstLoginAdmin.password,
    device,
  });
  const pendingAdmin = await service.completeFirstLogin({
    newPassword: 'PermanentPass2026!',
  });

  await assert.rejects(
    service.completeProfile({
      firstName: '',
      lastName: 'Ткаченко',
      phone: '+380671234567',
      email: null,
    }),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.kind, 'validation');
      return true;
    },
  );

  assert.deepEqual(await service.getMe(), pendingAdmin);
});

test('workers cannot use mock administrator profile completion flow', async () => {
  const service = new MockAuthService(new MemorySessionStorage());

  await service.login({
    login: driverAccount.login,
    password: driverAccount.password,
    device,
  });

  await assert.rejects(
    service.completeProfile({
      firstName: 'Водій',
      lastName: 'Тестовий',
      phone: '+380671234567',
      email: null,
    }),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, 'PROFILE_COMPLETION_NOT_AVAILABLE');
      assert.equal(error.kind, 'forbidden');
      return true;
    },
  );
});
