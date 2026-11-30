import assert from 'node:assert/strict';
import test from 'node:test';
import { createDispatcherBackend } from '../src/services/createDispatcherBackend.ts';
import { WebSessionStorage } from '../src/services/session/WebSessionStorage.ts';

const config = { apiMode: 'http', apiBaseUrl: 'https://backend.ngrok-free.dev', apiTimeoutMs: 1000 };
const user = { id: 'dispatcher-1', role: 'dispatcher', firstName: 'Іван', lastName: 'Петренко', phone: '+380671234567', email: null,
  isActive: true, mustChangePassword: false, profileCompleted: true, version: 1 };
const tokens = { accessToken: 'test-access', refreshToken: 'test-refresh', accessTokenExpiresAt: '2099-01-01T00:00:00Z', refreshTokenExpiresAt: '2099-02-01T00:00:00Z' };
const authenticated = { authenticationStatus: 'AUTHENTICATED', ...tokens, user, device: { id: 'device-1', installationId: 'installation-1', platform: 'web' } };
const order = { id: 'order-1', publicNumber: 'PF-2026-00001', status: 'waiting_logist', priority: 'urgent', serviceClass: 'standard',
  operationType: { id: 'operation-1', code: 'mortuary_pickup', name: 'Забір у морг' },
  customerName: 'Test Client', customerPhone: '+380671234567', pickupAddress: 'Pickup', destinationAddress: 'Destination',
  scheduledAt: '2026-12-01T10:00:00Z', createdAt: '2026-11-20T10:00:00Z', createdBy: { id: user.id, role: 'dispatcher', name: 'Іван Петренко' },
  clientPriceMinor: 10000, deceasedWeightKg: 80, dispatcherComment: null, historyCount: 1, version: 1 };
const directory = [{ ...order.operationType, isActive: true }];
const payload = { clientPriceMinor: 10000, customerName: 'Test Client', customerPhone: '+380671234567', pickupAddress: 'Pickup', destinationAddress: 'Destination',
  operationType: 'mortuary_pickup', priority: 'urgent', serviceClass: 'standard', deceasedWeightKg: 80, dispatcherComment: '', scheduledAt: '2026-12-01T10:00:00Z' };
function setup(handler, existingStorage) {
  const map = new Map();
  const storage = existingStorage ?? new WebSessionStorage({ getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value), removeItem: (key) => map.delete(key) });
  const calls = [];
  const backend = createDispatcherBackend(config, { storage,
    deviceIdentity: { getDeviceInfo: async () => ({ installationId: 'installation-1', platform: 'web', appVersion: 'test', buildNumber: 'test' }) },
    fetchImplementation: async (input, init) => {
      const call = { url: new URL(input), method: init.method, headers: new Headers(init.headers), body: init.body ? JSON.parse(init.body) : null };
      calls.push(call);
      const result = await handler(call);
      return new Response(JSON.stringify(result.body ?? { data: result.data }), { status: result.status ?? 200, headers: { 'Content-Type': 'application/json' } });
    },
  });
  return { ...backend, calls, storage };
}
const authHandler = (call) => {
  if (call.url.pathname === '/api/v1/auth/login') return { data: authenticated };
  if (call.url.pathname === '/api/v1/me') return { data: user };
  throw new Error(`Unexpected ${call.method} ${call.url.pathname}`);
};

test('HTTP composition logs in with a web installation, restores /me, sends all dispatcher requests and revokes logout', async () => {
  const backend = setup((call) => {
    const path = call.url.pathname;
    if (path === '/api/v1/auth/logout') return { data: { loggedOut: true, activeShiftPreserved: false, activeShiftId: null } };
    if (path === '/api/v1/orders') {
      if (call.method === 'POST') return { data: order };
      if (call.url.searchParams.has('status')) return { body: { data: [{ ...order, status: call.url.searchParams.get('status') }], meta: { requestId: 'test-request', totalCount: 1, hasMore: false, nextCursor: null } } };
      return { data: [order] };
    }
    if (path === '/api/v1/orders/order-1') return { data: { ...order, version: call.method === 'PATCH' ? 2 : 1 } };
    if (path === '/api/v1/orders/order-1/history') return { data: [], meta: {} };
    if (path === '/api/v1/operation-types') return { data: directory };
    return authHandler(call);
  });
  assert.equal((await backend.session.signIn('+38 (067) 123 45 67', 'test-password')).user.id, user.id);
  assert.equal(backend.calls[0].body.device.platform, 'web');
  assert.equal(backend.calls[0].body.login, '+380671234567');
  assert.equal((await backend.session.restore()).id, user.id);
  assert.equal((await backend.orders.listOperationalOrders())[0].id, order.id);
  for (const status of ['completed', 'cancelled']) {
    const page = await backend.orders.listTerminalOrdersPage({ status, search: ' PF ', limit: 50, cursor: 'cursor-1' });
    assert.equal(page.totalCount, 1);
    assert.equal(page.items[0].status, status);
  }
  assert.equal((await backend.orders.getOrder(order.id)).customerPhone, order.customerPhone);
  assert.deepEqual((await backend.orders.listOrderHistoryPage(order.id, { limit: 50 })).items, []);
  assert.equal((await backend.orders.listOperationTypes())[0].code, 'mortuary_pickup');
  await backend.orders.createOrder({ ...payload, idempotencyKey: 'create-stable-key' });
  await backend.orders.updateOrder(order.id, { ...payload, expectedVersion: 1 });
  const create = backend.calls.find((call) => call.url.pathname === '/api/v1/orders' && call.method === 'POST');
  assert.equal(create.headers.get('Idempotency-Key'), 'create-stable-key');
  assert.equal(create.body.operationTypeId, 'operation-1');
  assert.equal(create.body.dispatcherComment, null);
  const update = backend.calls.find((call) => call.method === 'PATCH');
  assert.equal(update.body.expectedVersion, 1);
  assert.ok(update.headers.get('Idempotency-Key'));
  const operational = backend.calls.find((call) => call.url.searchParams.get('lifecycle') === 'operational');
  assert.equal(operational.headers.get('Authorization'), 'Bearer test-access');
  assert.ok(backend.calls.every((call) => call.headers.get('ngrok-skip-browser-warning') === 'true'));
  assert.equal(backend.calls.find((call) => call.url.searchParams.has('status')).url.searchParams.get('search'), 'PF');
  await backend.session.signOut();
  assert.deepEqual(backend.calls.at(-1).body, { activeShiftHandling: 'none' });
  assert.equal(await backend.storage.load(), null);
});

test('a protected 401 refreshes once and retries the same request; expired refresh invalidates the UI session', async () => {
  let denied = true; let expired = false;
  const backend = setup((call) => {
    if (call.url.pathname === '/api/v1/auth/refresh') return expired
      ? { status: 401, body: { error: { code: 'REFRESH_TOKEN_EXPIRED', message: 'Expired' } } } : { data: { ...tokens, accessToken: 'fresh-access' } };
    if (call.url.pathname === '/api/v1/orders') {
      if (denied) { denied = false; return { status: 401, body: { error: { code: 'UNAUTHORIZED', message: 'Expired' } } }; }
      return { data: [order] };
    }
    return authHandler(call);
  });
  await backend.session.signIn('dispatcher', 'test-password');
  assert.equal((await backend.orders.listOperationalOrders()).length, 1);
  assert.equal(backend.calls.filter((call) => call.url.pathname === '/api/v1/auth/refresh').length, 1);
  assert.equal(backend.calls.at(-1).headers.get('Authorization'), 'Bearer fresh-access');
  let invalidations = 0;
  backend.session.subscribeInvalidation(() => { invalidations++; });
  denied = true; expired = true;
  await assert.rejects(backend.orders.listOperationalOrders(), { code: 'REFRESH_TOKEN_EXPIRED' });
  assert.equal(invalidations, 1);
  assert.equal(await backend.storage.load(), null);
});

test('logout network failure retains credentials; wrong roles are revoked and cannot enter workspace', async () => {
  const backend = setup((call) => call.url.pathname === '/api/v1/auth/logout' ? Promise.reject(new TypeError('offline')) : authHandler(call));
  await backend.session.signIn('dispatcher', 'test-password');
  await assert.rejects(backend.session.signOut(), { kind: 'network' });
  assert.ok(await backend.storage.load());
  const wrong = setup((call) => call.url.pathname === '/api/v1/me' ? { data: { ...user, role: 'logist' } }
    : call.url.pathname === '/api/v1/auth/logout' ? { data: { loggedOut: true, activeShiftPreserved: false, activeShiftId: null } } : authHandler(call));
  await assert.rejects(wrong.session.signIn('logist', 'test-password'), { code: 'DISPATCHER_ONLY' });
  assert.equal(wrong.calls.at(-1).url.pathname, '/api/v1/auth/logout');
  assert.equal(await wrong.storage.load(), null);
});

test('first login keeps one-time challenge out of persisted session and sends mobile completion contract', async () => {
  const backend = setup((call) => {
    if (call.url.pathname === '/api/v1/auth/login') return { data: { authenticationStatus: 'PASSWORD_CHANGE_REQUIRED', passwordChangeToken: 'one-time-test', expiresAt: '2099-01-01T00:00:00Z' } };
    if (call.url.pathname === '/api/v1/auth/complete-first-login') return { data: authenticated };
    return authHandler(call);
  });
  assert.equal((await backend.session.signIn('dispatcher', 'temporary-test')).status, 'password_change_required');
  assert.equal(await backend.storage.load(), null);
  assert.equal((await backend.session.completeFirstLogin('permanent-test')).role, 'dispatcher');
  const complete = backend.calls.find((call) => call.url.pathname === '/api/v1/auth/complete-first-login');
  assert.deepEqual(complete.body, { passwordChangeToken: 'one-time-test', newPassword: 'permanent-test', device: { installationId: 'installation-1', platform: 'web', appVersion: 'test', buildNumber: 'test' } });
  assert.equal(await backend.storage.loadFirstLoginChallenge(), null);
});

test('tab session survives adapter recreation, rejects corrupt data and does not persist first-login secrets', async () => {
  const map = new Map();
  const adapter = { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value), removeItem: (key) => map.delete(key) };
  const first = new WebSessionStorage(adapter);
  await first.save(tokens);
  await first.saveFirstLoginChallenge({ passwordChangeToken: 'one-time', passwordChangeTokenExpiresAt: '2099-01-01' });
  const second = new WebSessionStorage(adapter);
  assert.equal((await second.load()).accessToken, tokens.accessToken);
  assert.equal(await second.loadFirstLoginChallenge(), null);
  for (const key of map.keys()) map.set(key, 'invalid json');
  assert.equal(await second.load(), null);
  assert.equal(map.size, 0);
});

test('a late order response cannot reenter the workspace after logout', async () => {
  let finish;
  const backend = setup((call) => {
    if (call.url.pathname === '/api/v1/orders') return new Promise((resolve) => { finish = () => resolve({ data: [order] }); });
    if (call.url.pathname === '/api/v1/auth/logout') return { data: { loggedOut: true, activeShiftPreserved: false, activeShiftId: null } };
    return authHandler(call);
  });
  await backend.session.signIn('dispatcher', 'test-password');
  const pending = backend.orders.listOperationalOrders();
  await new Promise((resolve) => setImmediate(resolve));
  await backend.session.signOut();
  finish();
  await assert.rejects(pending, { code: 'SESSION_CHANGED' });
  assert.equal(await backend.storage.load(), null);
});
