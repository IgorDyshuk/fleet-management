import assert from 'node:assert/strict';
import test from 'node:test';

import {
  INSTALLATION_ID_KEY,
  PersistentDeviceIdentity,
} from '../src/services/device/persistentDeviceIdentity.ts';

class InMemoryInstallationStorage {
  values = new Map();

  async getItem(key) {
    return this.values.get(key) ?? null;
  }

  async setItem(key, value) {
    this.values.set(key, value);
  }
}

const createIdentity = (storage, overrides = {}) => {
  let sequence = 0;
  return new PersistentDeviceIdentity({
    buildInfo: () => ({ appVersion: 'development', buildNumber: 'development' }),
    createInstallationId: () => `test-installation-${++sequence}`,
    installationIdStorage: storage,
    platform: () => 'ios',
    ...overrides,
  });
};

test('device identity creates one stable installation ID per storage instance', async () => {
  const storage = new InMemoryInstallationStorage();
  const identity = createIdentity(storage);

  const first = await identity.getDeviceInfo();
  const second = await identity.getDeviceInfo();

  assert.equal(first.installationId, second.installationId);
  assert.equal(storage.values.get(INSTALLATION_ID_KEY), first.installationId);
  assert.equal(first.platform, 'ios');
  assert.equal(first.appVersion, 'development');
  assert.equal(first.buildNumber, 'development');
  assert.deepEqual(Object.keys(first).sort(), [
    'appVersion',
    'buildNumber',
    'installationId',
    'platform',
  ]);
});

test('a fresh installation storage receives a distinct generated ID and Android platform', async () => {
  const firstStorage = new InMemoryInstallationStorage();
  const secondStorage = new InMemoryInstallationStorage();
  const first = await createIdentity(firstStorage).getDeviceInfo();
  const second = await createIdentity(secondStorage, {
    createInstallationId: () => 'test-installation-2',
    platform: () => 'android',
  }).getDeviceInfo();

  assert.notEqual(first.installationId, second.installationId);
  assert.equal(second.platform, 'android');
  assert.equal(second.platform === 'web', false);
});
