import assert from 'node:assert/strict';
import test from 'node:test';

import { PushDeviceService } from '../src/services/push/pushDeviceService.ts';

const device = {
  id: 'device-1',
  installationId: 'installation-1',
  isActive: true,
  pushStatus: 'registered',
  version: 1,
};

test('push device lifecycle uses authenticated backend endpoints and an idempotent token update', async () => {
  const requests = [];
  const service = new PushDeviceService({
    request: async (request) => {
      requests.push(request);
      return device;
    },
  });

  await service.register({
    installationId: 'installation-1',
    platform: 'ios',
    pushProvider: 'expo',
    pushToken: 'ExponentPushToken[token-1]',
    appVersion: '0.1.0',
    buildNumber: '12',
  });
  await service.updateToken('device-1', {
    platform: 'ios',
    pushProvider: 'expo',
    pushToken: 'ExponentPushToken[token-2]',
    appVersion: '0.1.0',
    buildNumber: '12',
  }, 'token-update-1');
  await service.heartbeat('device-1', {
    appVersion: '0.1.0',
    buildNumber: '12',
    pushStatus: 'registered',
  });

  assert.deepEqual(requests.map(({ method, path, authenticated, idempotencyKey }) => ({
    method, path, authenticated, idempotencyKey,
  })), [
    { method: 'POST', path: '/api/v1/devices/register', authenticated: true, idempotencyKey: undefined },
    { method: 'PATCH', path: '/api/v1/devices/device-1/push-token', authenticated: true, idempotencyKey: 'token-update-1' },
    { method: 'POST', path: '/api/v1/devices/device-1/heartbeat', authenticated: true, idempotencyKey: undefined },
  ]);
});
