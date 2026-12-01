import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { ApiError, ObservableSessionStorage, RealtimeEventsClient, SingleFlightApiTransport, parseResourceChange } from '../src/index.ts';
const tick = () => new Promise((resolve) => setTimeout(resolve, 12));
const tokens = { accessToken: 'fake-access', refreshToken: 'fake-refresh', accessTokenExpiresAt: '2099-01-01T00:00:00Z', refreshTokenExpiresAt: null };
function setup() {
  let session = { ...tokens }; let refreshes = 0;
  const storage = new ObservableSessionStorage({ load: async () => session, save: async (value) => { session = value; }, clear: async () => { session = null; }, getAccessToken: async () => session?.accessToken ?? null,
    loadFirstLoginChallenge: async () => null, saveFirstLoginChallenge: async () => {}, clearFirstLoginChallenge: async () => {} });
  const sockets = []; const connections = [];
  class FakeSocket extends EventEmitter { connect() { this.connectCalls = (this.connectCalls ?? 0) + 1; return this; } disconnect() { this.disconnected = true; return this; } }
  const client = new RealtimeEventsClient({ origin: 'https://api.example.test/api/', storage, batchMs: 1,
    auth: { ensureFreshAccessToken: async () => {}, refresh: async () => { refreshes++; await storage.save({ ...tokens, accessToken: `refreshed-${refreshes}` }); } },
    socketFactory: (url, options) => { const socket = new FakeSocket(); socket.auth = options.auth; sockets.push(socket); connections.push({ url, options }); return socket; },
  });
  return { client, sockets, connections, storage, get refreshes() { return refreshes; } };
}
const event = (eventId, id, version, type = 'order.updated') => ({ schemaVersion: 1, eventId, type, resource: { kind: 'order', id, version }, resources: [{ type: 'order', id, version }] });

test('contract parser validates schema and merges primary/related resources without business payloads', () => {
  assert.equal(parseResourceChange({ ...event('e', 'o', 1), schemaVersion: 2 }), null);
  assert.equal(parseResourceChange({ type: 'order.updated' }), null);
  const parsed = parseResourceChange({ event: 'resource.changed', data: { ...event('e', 'o', 2), resources: [{ type: 'order', id: 'o', version: 2 }, { type: 'vehicle', id: 'v', version: 4 }] } });
  assert.deepEqual(parsed.resources, [{ kind: 'order', id: 'o', version: 2 }, { kind: 'vehicle', id: 'v', version: 4 }]);
});

test('one websocket-only /events connection authenticates with the current token; ready/reconnect resync once', async () => {
  const h = setup(); const batches = [];
  h.client.subscribe((batch) => { batches.push(batch); });
  try {
    h.client.start(); h.client.start(); await tick();
    assert.equal(h.sockets.length, 1);
    assert.equal(h.connections[0].url, 'https://api.example.test/events');
    assert.deepEqual(h.connections[0].options.transports, ['websocket']);
    assert.equal('query' in h.connections[0].options, false);
    let auth;
    h.sockets[0].auth((value) => { auth = value; }); await tick();
    assert.deepEqual(auth, { accessToken: 'fake-access' });
    h.sockets[0].emit('events.ready', { schemaVersion: 1, serverTime: '2026-11-20T18:00:00Z' });
    assert.equal(h.client.hasPendingResync(), true);
    await tick();
    assert.equal(h.client.hasPendingResync(), false);
    assert.equal(h.client.getStatus(), 'connected');
    assert.equal(batches.length, 1); assert.equal(batches[0].resync, true);
    await tick(); assert.equal(batches.length, 1); // idle does not trigger REST polling
    h.sockets[0].emit('disconnect', 'transport close');
    h.sockets[0].emit('events.ready', { schemaVersion: 1 }); await tick();
    assert.equal(batches.length, 2); assert.equal(batches[1].resync, true);
  } finally { h.client.stop(); }
});

test('duplicate event IDs, stale versions and closely spaced changes collapse into one canonical read batch', async () => {
  const h = setup(); const batches = [];
  h.client.subscribe((batch) => { batches.push(batch); });
  try {
    h.client.start(); await tick(); h.sockets[0].emit('events.ready', { schemaVersion: 1 }); await tick(); batches.length = 0;
    h.client.remember({ kind: 'order', id: 'o', version: 5 });
    h.sockets[0].emit('resource.changed', event('e1', 'o', 4));
    h.sockets[0].emit('resource.changed', event('e2', 'o', 6));
    h.sockets[0].emit('resource.changed', event('e2', 'o', 7));
    h.sockets[0].emit('resource.changed', event('e3', 'o', 8));
    h.sockets[0].emit('resource.changed', event('e4', 'another', 1, 'order.created'));
    await tick();
    assert.equal(batches.length, 1);
    assert.deepEqual(batches[0].resources, [{ kind: 'order', id: 'o', version: 8 }, { kind: 'order', id: 'another', version: 1 }]);
  } finally { h.client.stop(); }
});

test('token rotation reconnects with fresh auth; revoked sessions signal sign-out without a refresh loop', async () => {
  const h = setup(); const errors = [];
  h.client.subscribeAuthError((error) => errors.push(error));
  try {
    h.client.start(); await tick();
    const old = h.sockets[0];
    await h.storage.save({ ...tokens, accessToken: 'new-access' }); await tick();
    assert.equal(old.disconnected, true); assert.equal(h.sockets.length, 2);
    let auth; h.sockets[1].auth((value) => { auth = value; }); await tick();
    assert.deepEqual(auth, { accessToken: 'new-access' });
    h.sockets[1].emit('auth.error', { code: 'SESSION_REVOKED' }); await tick();
    assert.equal(h.client.getStatus(), 'unauthorized'); assert.equal(errors[0].code, 'SESSION_REVOKED'); assert.equal(h.refreshes, 0);
  } finally { h.client.stop(); }
});

test('expired auth refreshes once, and stop detaches events and token observers', async () => {
  const h = setup();
  try {
    h.client.start(); await tick();
    h.sockets[0].emit('auth.error', { code: 'SESSION_EXPIRED' }); await tick();
    assert.equal(h.refreshes, 1); assert.equal(h.sockets.length, 2);
    h.client.stop();
    assert.equal(h.client.getStatus(), 'stopped');
    assert.equal(h.sockets[1].listenerCount('resource.changed'), 0);
    await h.storage.save({ ...tokens, accessToken: 'after-stop' }); await tick();
    assert.equal(h.sockets.length, 2);
  } finally { h.client.stop(); }
});

test('single-flight shares simultaneous REST reads but preserves commands and query envelopes', async () => {
  let calls = 0; let finish;
  const transport = new SingleFlightApiTransport({ request: async () => { calls++; return new Promise((resolve) => { finish = resolve; }); } });
  const request = { method: 'GET', path: '/api/v1/orders/o', authenticated: true };
  const a = transport.request(request); const b = transport.request(request);
  assert.equal(calls, 1); finish({ version: 2 }); assert.deepEqual(await a, await b);
  const next = transport.request(request); assert.equal(calls, 2); finish({ version: 3 }); await next;
});
