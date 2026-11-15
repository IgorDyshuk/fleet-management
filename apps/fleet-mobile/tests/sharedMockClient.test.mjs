import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
    body: { actorUserId: 'user-logist-1', args: [], method: 'listOrders', service: 'orders' },
  }]);
});

test('shared mock exposes operational and terminal page methods without serializing AbortSignal', async () => {
  const requests = [];
  await withMockFetch(async (_url, init) => {
    const body = JSON.parse(init.body);
    requests.push(body);
    return new Response(JSON.stringify({
      result: body.method === 'listOperationalOrders'
        ? []
        : { hasMore: false, items: [], nextCursor: null, totalCount: 0 },
    }), {
      headers: { 'content-type': 'application/json' },
      status: 200,
    });
  }, async () => {
    const scenario = createSharedMockScenarioClient({
      baseUrl: 'http://127.0.0.1:4010/',
      getActorUserId: () => 'user-logist-1',
      timeoutMs: 2_000,
    });

    assert.deepEqual(await scenario.ordersService.listOperationalOrders(), []);
    assert.deepEqual(await scenario.ordersService.listTerminalOrdersPage({
      limit: 10,
      search: 'PF',
      signal: new AbortController().signal,
      status: 'completed',
    }), { hasMore: false, items: [], nextCursor: null, totalCount: 0 });
  });

  assert.deepEqual(requests, [
    { actorUserId: 'user-logist-1', args: [], method: 'listOperationalOrders', service: 'orders' },
    {
      actorUserId: 'user-logist-1',
      args: [{ limit: 10, search: 'PF', status: 'completed' }],
      method: 'listTerminalOrdersPage',
      service: 'orders',
    },
  ]);

  const server = await readFile(
    new URL('../scripts/shared-mock-server.mjs', import.meta.url),
    'utf8',
  );
  assert.match(server, /'listOperationalOrders'/);
  assert.match(server, /'listTerminalOrdersPage'/);
});

test('shared mock exposes the logist driver resources projection from its server state', async () => {
  const requests = [];
  await withMockFetch(async (_url, init) => {
    requests.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ result: [] }), {
      headers: { 'content-type': 'application/json' },
      status: 200,
    });
  }, async () => {
    const scenario = createSharedMockScenarioClient({
      baseUrl: 'http://127.0.0.1:4010',
      getActorUserId: () => 'user-logist-1',
      timeoutMs: 2_000,
    });

    assert.deepEqual(await scenario.adminUsersService.listLogistDrivers(), []);
  });

  assert.deepEqual(requests, [{
    actorUserId: 'user-logist-1',
    args: [],
    method: 'listLogistDrivers',
    service: 'adminUsers',
  }]);

  const server = await readFile(
    new URL('../scripts/shared-mock-server.mjs', import.meta.url),
    'utf8',
  );
  assert.match(server, /'listLogistDrivers'/);
});

test('shared mock exposes repair permission instead of treating capabilities as an RPC method', () => {
  const scenario = createSharedMockScenarioClient({
    baseUrl: 'http://127.0.0.1:4010',
    getActorUserId: () => 'user-logist-1',
    timeoutMs: 2_000,
  });

  assert.deepEqual(scenario.adminVehiclesService.capabilities, {
    assign_driver: true,
    create: true,
    edit: true,
    lifecycle: true,
    maintenance: true,
  });
  assert.equal(typeof scenario.adminVehiclesService.capabilities, 'object');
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
    actorUserId: 'user-driver-1',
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

test('shared overview advertises only supported RPC methods so the full journal can use local pagination', async () => {
  const requests = [];
  const deletionEvent = {
    id: 'user-deleted-worker', title: 'Видалено працівника',
    description: 'Адміністратор · Олег Петренко', occurredAt: '2026-11-15T09:45:00Z',
    time: 'Щойно', accent: 'red', fallback: '×', icon: { ios: 'trash' },
    showInOverview: false,
  };
  await withMockFetch(async (_url, init) => {
    requests.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ result: {
      attentionEvents: [], metrics: [], recentEvents: [deletionEvent],
    } }), { status: 200 });
  }, async () => {
    const { adminOverviewService } = createSharedMockScenarioClient({
      baseUrl: 'http://127.0.0.1:4010', getActorUserId: () => 'user-admin-1', timeoutMs: 2000,
    });
    assert.equal(adminOverviewService.listRecentEventsPage, undefined);
    assert.equal(adminOverviewService.subscribe, undefined);
    assert.deepEqual((await adminOverviewService.getOverview()).recentEvents, [deletionEvent]);
  });
  assert.deepEqual(requests, [{
    actorUserId: 'user-admin-1', args: [], service: 'adminOverview', method: 'getOverview',
  }]);
});
