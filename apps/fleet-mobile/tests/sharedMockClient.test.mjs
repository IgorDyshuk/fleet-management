import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError } from '@project-fleet/api-client';

import { createSharedMockScenarioClient } from '../src/services/mock/sharedMockClient.ts';

const withMockFetch = async (handler, operation) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = handler;
  try {
    await operation();
  } finally {
    globalThis.fetch = originalFetch;
  }
};

test('shared mock orders send internal RPC calls to the configured server', async () => {
  const requests = [];
  await withMockFetch(async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ result: [] }), {
      headers: { 'content-type': 'application/json' },
      status: 200,
    });
  }, async () => {
    const scenario = createSharedMockScenarioClient({
      baseUrl: 'http://127.0.0.1:4010/',
      getActorUserId: () => 'user-logist-1',
      timeoutMs: 2_000,
    });

    assert.deepEqual(await scenario.ordersService.listOrders(), []);
  });

  assert.deepEqual(requests, [{
    url: 'http://127.0.0.1:4010/__mock/rpc',
    body: { args: [], method: 'listOrders', service: 'orders' },
  }]);
});

test('shared mock driver commands preserve the actor from the current simulator', async () => {
  const requests = [];
  await withMockFetch(async (_url, init) => {
    const body = JSON.parse(init.body);
    requests.push(body);
    return new Response(JSON.stringify({
      result: body.method === 'getSnapshot'
        ? { shifts: [], trips: [], users: [], vehicles: [] }
        : {
            driverId: 'user-driver-1',
            endedAt: null,
            endedByUserId: null,
            endReason: null,
            id: 'shift-shared',
            startedAt: '2026-08-11T10:00:00.000Z',
            status: 'active',
            vehicleId: 'vehicle-1',
          },
    }), { headers: { 'content-type': 'application/json' }, status: 200 });
  }, async () => {
    const scenario = createSharedMockScenarioClient({
      baseUrl: 'http://127.0.0.1:4010',
      getActorUserId: () => 'user-driver-1',
      timeoutMs: 2_000,
    });

    await scenario.driverService.startShift('vehicle-1');
  });

  assert.deepEqual(requests[0], {
    args: ['user-driver-1', 'vehicle-1'],
    method: 'startShift',
    service: 'fleet',
  });
});

test('shared mock client restores structured server errors', async () => {
  await withMockFetch(async () => new Response(JSON.stringify({
    error: {
      code: 'ORDER_VERSION_CONFLICT',
      kind: 'conflict',
      message: 'Version conflict',
      status: 409,
    },
  }), { headers: { 'content-type': 'application/json' }, status: 409 }), async () => {
    const scenario = createSharedMockScenarioClient({
      baseUrl: 'http://127.0.0.1:4010',
      getActorUserId: () => null,
      timeoutMs: 2_000,
    });

    await assert.rejects(
      () => scenario.ordersService.getOrder('missing'),
      (error) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.code, 'ORDER_VERSION_CONFLICT');
        assert.equal(error.kind, 'conflict');
        return true;
      },
    );
  });
});
