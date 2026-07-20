import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ApiError,
  HttpAdminUsersService,
  HttpAuthService,
  HttpDriverService,
} from '../src/index.ts';

class TestSessionStorage {
  session = null;

  async load() {
    return this.session;
  }

  async save(session) {
    this.session = session;
  }

  async clear() {
    this.session = null;
  }
}

const config = {
  baseUrl: 'https://staging.example.test',
  timeoutMs: 15_000,
};

const expectPendingContract = async (operation, serviceName) => {
  await assert.rejects(operation(), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.kind, 'configuration');
    assert.equal(error.code, 'HTTP_CONTRACT_NOT_CONNECTED');
    assert.equal(error.details.service, serviceName);
    assert.equal(error.details.baseUrl, config.baseUrl);
    return true;
  });
};

test('HttpAuthService allows an empty session bootstrap before OpenAPI is connected', async () => {
  const service = new HttpAuthService(config, new TestSessionStorage());
  assert.equal(await service.restoreSession(), null);
});

test('HTTP service targets fail operations explicitly without guessing backend DTOs', async () => {
  await expectPendingContract(
    () =>
      new HttpAuthService(config, new TestSessionStorage()).login({
        login: 'driver@example.test',
        password: 'secret',
        device: {
          installationId: 'installation',
          platform: 'web',
          appVersion: '1.0.0',
          buildNumber: '1',
        },
      }),
    'AuthService',
  );
  await expectPendingContract(
    () => new HttpDriverService(config).getBootstrapState(),
    'DriverService',
  );
  await expectPendingContract(
    () => new HttpAdminUsersService(config).list(),
    'AdminUsersService',
  );
});
