import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError } from '@project-fleet/api-client';

import {
  AuthSecureStorage,
  FIRST_LOGIN_CHALLENGE_STORAGE_KEY,
  SESSION_STORAGE_KEY,
} from '../src/services/storage/authSecureStorage.ts';

class InMemorySecureStorage {
  values = new Map();

  async deleteItem(key) {
    this.values.delete(key);
  }

  async getItem(key) {
    return this.values.get(key) ?? null;
  }

  async setItem(key, value) {
    this.values.set(key, value);
  }
}

const session = {
  accessToken: 'fake-access-token',
  accessTokenExpiresAt: '2026-07-21T12:00:00Z',
  refreshToken: 'fake-refresh-token',
  refreshTokenExpiresAt: '2026-08-21T12:00:00Z',
  registeredDeviceId: 'device-1',
};

test('secure storage reads, overwrites and clears a versioned session', async () => {
  const adapter = new InMemorySecureStorage();
  const storage = new AuthSecureStorage(adapter);

  assert.equal(await storage.load(), null);
  await storage.save(session);
  assert.deepEqual(await storage.load(), session);

  await storage.save({ ...session, accessToken: 'fake-access-token-replaced' });
  assert.equal((await storage.load()).accessToken, 'fake-access-token-replaced');
  assert.equal(await storage.getAccessToken(), 'fake-access-token-replaced');

  await storage.clear();
  assert.equal(await storage.load(), null);
});

test('secure storage keeps first-login challenge separate and clear removes both secrets', async () => {
  const adapter = new InMemorySecureStorage();
  const storage = new AuthSecureStorage(adapter);
  const challenge = {
    passwordChangeToken: 'fake-password-change-token',
    passwordChangeTokenExpiresAt: '2026-07-21T12:15:00Z',
  };

  await storage.save(session);
  await storage.saveFirstLoginChallenge(challenge);
  assert.deepEqual(await storage.loadFirstLoginChallenge(), challenge);

  await storage.clear();
  assert.equal(await storage.load(), null);
  assert.equal(await storage.loadFirstLoginChallenge(), null);
  assert.equal(adapter.values.has(SESSION_STORAGE_KEY), false);
  assert.equal(adapter.values.has(FIRST_LOGIN_CHALLENGE_STORAGE_KEY), false);
});

test('secure storage removes corrupted and unknown-version records without crashing', async () => {
  const adapter = new InMemorySecureStorage();
  const storage = new AuthSecureStorage(adapter);

  adapter.values.set(SESSION_STORAGE_KEY, '{broken-json');
  assert.equal(await storage.load(), null);
  assert.equal(adapter.values.has(SESSION_STORAGE_KEY), false);

  adapter.values.set(
    FIRST_LOGIN_CHALLENGE_STORAGE_KEY,
    JSON.stringify({
      schemaVersion: 99,
      passwordChangeToken: 'secret',
      passwordChangeTokenExpiresAt: 'later',
    }),
  );
  assert.equal(await storage.loadFirstLoginChallenge(), null);
  assert.equal(adapter.values.has(FIRST_LOGIN_CHALLENGE_STORAGE_KEY), false);
});

test('secure storage normalizes adapter failures without exposing stored values', async () => {
  const failingAdapter = {
    async deleteItem() {},
    async getItem() {
      throw new Error('keychain unavailable: fake-access-token');
    },
    async setItem() {},
  };
  const storage = new AuthSecureStorage(failingAdapter);

  await assert.rejects(
    () => storage.load(),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, 'SECURE_STORAGE_READ_FAILED');
      assert.equal(error.message.includes('fake-access-token'), false);
      return true;
    },
  );
});
