import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError, FetchApiTransport } from '../src/index.ts';

const createTransport = (fetchImplementation, options = {}) =>
  new FetchApiTransport({
    baseUrl: 'https://api.example.test/api/',
    fetchImplementation,
    timeoutMs: 1_000,
    ...options,
  });

const jsonResponse = (body, options = {}) =>
  new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json', ...(options.headers ?? {}) },
    status: options.status ?? 200,
  });

test('transport joins URLs, serializes query/body and unwraps data envelopes', async () => {
  let capturedUrl;
  let capturedInit;
  const transport = createTransport(async (url, init) => {
    capturedUrl = url;
    capturedInit = init;
    return jsonResponse({
      data: { id: 'worker-1' },
      meta: { requestId: 'request-1' },
    });
  });

  const data = await transport.request({
    body: { enabled: true },
    idempotencyKey: 'test-idempotency-key',
    method: 'POST',
    path: '/workers',
    query: { limit: 20, search: 'Іван', skipped: null },
  });

  assert.deepEqual(data, { id: 'worker-1' });
  assert.equal(
    capturedUrl.toString(),
    'https://api.example.test/api/workers?limit=20&search=%D0%86%D0%B2%D0%B0%D0%BD',
  );
  assert.equal(capturedInit.headers.get('Accept'), 'application/json');
  assert.equal(capturedInit.headers.get('Content-Type'), 'application/json');
  assert.equal(capturedInit.headers.get('Authorization'), null);
  assert.equal(capturedInit.headers.get('Idempotency-Key'), 'test-idempotency-key');
  assert.equal(capturedInit.body, '{"enabled":true}');
});

test('transport can preserve a successful envelope when endpoint metadata is required', async () => {
  const envelope = {
    data: [{ id: 'order-1' }],
    meta: { hasMore: false, nextCursor: null, requestId: 'request-page-1' },
  };
  const transport = createTransport(async () => jsonResponse(envelope));

  const response = await transport.request({
    method: 'GET',
    path: '/vehicles/vehicle-1/completed-orders',
    responseMode: 'envelope',
  });

  assert.deepEqual(response, envelope);
});

test('transport adds Authorization only to authenticated requests with a token', async () => {
  const authorizations = [];
  const contentTypes = [];
  const transport = createTransport(
    async (_url, init) => {
      authorizations.push(init.headers.get('Authorization'));
      contentTypes.push(init.headers.get('Content-Type'));
      return jsonResponse({ data: { ok: true }, meta: { requestId: 'request-2' } });
    },
    { tokenProvider: { getAccessToken: async () => 'fake-access-token' } },
  );

  await transport.request({ method: 'GET', path: 'public' });
  await transport.request({ authenticated: true, method: 'GET', path: 'private' });

  assert.deepEqual(authorizations, [null, 'Bearer fake-access-token']);
  assert.deepEqual(contentTypes, [null, null]);
});

test('transport handles empty bodies and 204 responses without assuming JSON', async () => {
  const transport = createTransport(async (_url, init) => {
    if (init.method === 'DELETE') {
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 200 });
  });

  assert.equal(await transport.request({ method: 'GET', path: 'empty' }), undefined);
  assert.equal(
    await transport.request({ method: 'DELETE', path: 'empty-resource' }),
    undefined,
  );
});

test('transport maps typed backend error envelopes and request IDs', async () => {
  const transport = createTransport(async () =>
    jsonResponse(
      {
        error: {
          code: 'USER_INACTIVE',
          details: { reason: 'disabled' },
          message: 'Account is inactive.',
          requestId: 'request-3',
        },
      },
      { status: 403 },
    ),
  );

  await assert.rejects(
    () => transport.request({ authenticated: true, method: 'GET', path: 'me' }),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.kind, 'forbidden');
      assert.equal(error.code, 'USER_INACTIVE');
      assert.equal(error.requestId, 'request-3');
      assert.deepEqual(error.details, { reason: 'disabled' });
      return true;
    },
  );
});

test('transport safely handles unknown, non-JSON and malformed success responses', async () => {
  const responses = [
    new Response('maintenance window', { status: 503 }),
    new Response('{broken-json', { status: 200 }),
  ];
  const transport = createTransport(async () => responses.shift());

  await assert.rejects(
    () => transport.request({ method: 'GET', path: 'unavailable' }),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.kind, 'server');
      assert.equal(error.code, 'HTTP_503');
      return true;
    },
  );
  await assert.rejects(
    () => transport.request({ method: 'GET', path: 'broken' }),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.kind, 'invalid_response');
      assert.equal(error.code, 'RESPONSE_ENVELOPE_INVALID');
      return true;
    },
  );
});

test('transport rejects an oversized response before reading its body', async () => {
  let bodyRead = false;
  const transport = createTransport(async () => ({
    headers: new Headers({ 'content-length': '3000000' }),
    ok: true,
    status: 200,
    text: async () => {
      bodyRead = true;
      return '{"data":[]}';
    },
  }));

  await assert.rejects(
    () => transport.request({
      maxResponseBytes: 2_000_000,
      method: 'GET',
      path: 'history',
    }),
    (error) => error instanceof ApiError && error.code === 'RESPONSE_TOO_LARGE',
  );
  assert.equal(bodyRead, false);
});

test('transport never retries a 401 response and logs only redacted metadata', async () => {
  let callCount = 0;
  const events = [];
  const transport = createTransport(
    async () => {
      callCount += 1;
      return jsonResponse(
        { error: { code: 'SESSION_REVOKED', message: 'Session revoked.' } },
        { status: 401 },
      );
    },
    { logger: { onRequestCompleted: (event) => events.push(event) } },
  );

  await assert.rejects(() =>
    transport.request({
      authenticated: true,
      body: { password: 'not-for-logs' },
      method: 'POST',
      path: 'auth/logout',
    }),
  );

  assert.equal(callCount, 1);
  assert.deepEqual(Object.keys(events[0]).sort(), [
    'durationMs',
    'errorCode',
    'method',
    'path',
    'requestId',
    'status',
  ]);
  assert.equal(JSON.stringify(events).includes('not-for-logs'), false);
  assert.equal(JSON.stringify(events).includes('Authorization'), false);
});

test('transport distinguishes network failure, timeout and caller abort', async () => {
  const networkTransport = createTransport(async () => {
    throw new TypeError('Network request failed');
  });
  await assert.rejects(
    () => networkTransport.request({ method: 'GET', path: 'network' }),
    (error) => error instanceof ApiError && error.code === 'NETWORK_ERROR',
  );

  const abortingFetch = (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      });
    });
  const timeoutTransport = createTransport(abortingFetch, { timeoutMs: 1 });
  await assert.rejects(
    () => timeoutTransport.request({ method: 'GET', path: 'timeout' }),
    (error) => error instanceof ApiError && error.code === 'REQUEST_TIMEOUT',
  );

  const controller = new AbortController();
  const abortedTransport = createTransport(abortingFetch);
  const promise = abortedTransport.request({
    method: 'GET',
    path: 'aborted',
    signal: controller.signal,
  });
  controller.abort();
  await assert.rejects(
    () => promise,
    (error) => error instanceof ApiError && error.code === 'REQUEST_ABORTED',
  );
});

test('transport rejects invalid configuration before a request is issued', () => {
  assert.throws(
    () => new FetchApiTransport({ baseUrl: '', timeoutMs: 1_000 }),
    (error) => error instanceof ApiError && error.code === 'API_BASE_URL_REQUIRED',
  );
  assert.throws(
    () => new FetchApiTransport({ baseUrl: 'ftp://api.example.test', timeoutMs: 1_000 }),
    (error) => error instanceof ApiError && error.code === 'API_BASE_URL_INVALID',
  );
});
