import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  formatUkrainianPhone,
  isCompleteUkrainianPhone,
  normalizeUkrainianPhone,
  parseUkrainianPhoneInput,
} from '../src/components/ukrainianPhone.ts';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(testDirectory, '../../..');
const readRepositoryFile = (path) => readFile(join(repositoryRoot, path), 'utf8');

test('Ukrainian phone formatter keeps the prefix and builds groups progressively', () => {
  const cases = [
    ['', '+38'],
    ['0', '+38 (0'],
    ['06', '+38 (06'],
    ['067', '+38 (067'],
    ['0671', '+38 (067) 1'],
    ['067123', '+38 (067) 123'],
    ['06712345', '+38 (067) 123 45'],
    ['0671234567', '+38 (067) 123 45 67'],
  ];

  for (const [input, expected] of cases) {
    assert.equal(formatUkrainianPhone(input), expected);
  }
});

test('Ukrainian phone normalization accepts local, national and formatted values', () => {
  const inputs = [
    '0671234567',
    '380671234567',
    '+380671234567',
    '+38 (067) 123 45 67',
    '067-123-45-67',
    '  +380 671234567  ',
  ];

  for (const input of inputs) {
    assert.equal(normalizeUkrainianPhone(input), '+380671234567');
    assert.equal(formatUkrainianPhone(input), '+38 (067) 123 45 67');
    assert.equal(isCompleteUkrainianPhone(input), true);
  }
});

test('partial, empty and invalid phone values stay distinct from a valid number', () => {
  assert.equal(normalizeUkrainianPhone(''), null);
  assert.equal(normalizeUkrainianPhone('+38'), '+38');
  assert.equal(formatUkrainianPhone('+38 ('), '+38');
  assert.equal(isCompleteUkrainianPhone('+38'), false);
  assert.equal(isCompleteUkrainianPhone('067123456'), false);
  assert.equal(isCompleteUkrainianPhone('+38 (011) 111 11 11'), false);
  assert.equal(isCompleteUkrainianPhone('+12345678901'), false);
  assert.equal(isCompleteUkrainianPhone('+38067abc4567'), false);
  assert.equal(parseUkrainianPhoneInput('+3806712345678').error, 'overflow');
  assert.equal(parseUkrainianPhoneInput('380671234567').error, null);
});

test('formatter does not create duplicate prefixes or mutate source values', () => {
  const source = '+38 (067) 123 45 67';
  const snapshot = source;

  assert.equal(formatUkrainianPhone(source), source);
  assert.equal(formatUkrainianPhone(formatUkrainianPhone(source)), source);
  assert.equal(formatUkrainianPhone('+38380671234567'), '+38380671234567');
  assert.equal(source, snapshot);
});

test('phone-only forms use the shared component while login and search remain generic', async () => {
  const [component, profile, create, edit, login, users] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/components/UkrainianPhoneInput.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/app/(app)/complete-admin-profile.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminCreateUserScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminEditUserScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/app/(auth)/login.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminUsersScreen.tsx'),
  ]);

  assert.ok(component.includes('parseUkrainianPhoneInput'));
  assert.ok(component.includes("keyboardType={inputProps.keyboardType ?? 'phone-pad'}"));
  assert.ok(profile.includes('UkrainianPhoneInput'));
  assert.ok(create.includes('UkrainianPhoneInput'));
  assert.ok(edit.includes('UkrainianPhoneInput'));
  assert.ok(login.includes('admin.fleet'));
  assert.equal(login.includes('<UkrainianPhoneInput'), false);
  assert.equal(login.includes('keyboardType="phone-pad"'), false);
  assert.ok(users.includes('setQuery={onQueryChange}'));
  assert.equal(users.includes('UkrainianPhoneInput'), false);
});
