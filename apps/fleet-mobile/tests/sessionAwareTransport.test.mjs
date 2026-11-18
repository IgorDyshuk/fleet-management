import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError } from '@project-fleet/api-client';

import { SessionAwareApiTransport } from '../src/services/api/sessionAwareTransport.ts';

class RecordingTransport {
  constructor(responses) {
    this.responses = [...responses];
    this.requests = [];
  }

  async request(request) {
    this.requests.push(request);
    const response = this.responses.shift();
    if (response instanceof Error) {
      throw response;
    }
    return response;
  }
}

class RecordingAuth {
  constructor() {
    this.ensureCalls = 0;
    this.refreshCalls = 0;
  }

  async ensureFreshAccessToken() {
    this.ensureCalls += 1;
  }

  async refresh() {
    this.refreshCalls += 1;
  }
}

test('session-aware transport refreshes before every protected request', async () => {
  const base = new RecordingTransport([{ users: [] }]);
  const auth = new RecordingAuth();
  const transport = new SessionAwareApiTransport(base, auth);

  await transport.request({ authenticated: true, method: 'GET', path: '/api/v1/users' });

  assert.equal(auth.ensureCalls, 1);
  assert.equal(auth.refreshCalls, 0);
  assert.equal(base.requests.length, 1);
});

test('session-aware transport recovers a rejected idempotent command once', async () => {
  const base = new RecordingTransport([
    new ApiError({ kind: 'unauthorized', code: 'TOKEN_EXPIRED', status: 401 }),
    { created: true },
  ]);
  const auth = new RecordingAuth();
  const transport = new SessionAwareApiTransport(base, auth);
  const request = {
    authenticated: true,
    body: { firstName: 'Тест' },
    idempotencyKey: 'mobile-test-key',
    method: 'POST',
    path: '/api/v1/users',
  };

  assert.deepEqual(await transport.request(request), { created: true });
  assert.equal(auth.ensureCalls, 1);
  assert.equal(auth.refreshCalls, 1);
  assert.deepEqual(base.requests, [request, request]);
});

test('session-aware transport never retries a non-idempotent mutation after 401', async () => {
  const unauthorized = new ApiError({
    kind: 'unauthorized',
    code: 'SESSION_REVOKED',
    status: 401,
  });
  const base = new RecordingTransport([unauthorized]);
  const auth = new RecordingAuth();
  const transport = new SessionAwareApiTransport(base, auth);

  await assert.rejects(
    () => transport.request({ authenticated: true, method: 'POST', path: '/unsafe' }),
    (error) => error === unauthorized,
  );

  assert.equal(auth.refreshCalls, 0);
  assert.equal(base.requests.length, 1);
});

test('deleted account errors are preserved without refresh or command replay', async () => {
  const error = new ApiError({ kind: 'unauthorized', code: 'USER_DELETED', status: 401 });
  const base = new RecordingTransport([error]);
  const auth = new RecordingAuth();
  await assert.rejects(() => new SessionAwareApiTransport(base, auth).request({
    authenticated: true, method: 'POST', path: '/command', idempotencyKey: 'same-key',
  }), (e) => e === error);
  assert.equal(auth.refreshCalls, 0);
  assert.equal(base.requests.length, 1);
});
