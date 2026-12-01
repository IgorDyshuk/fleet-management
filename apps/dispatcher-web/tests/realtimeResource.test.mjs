import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { ObservableSessionStorage, RealtimeEventsClient, SingleFlightApiTransport } from '../../../packages/api-client/src/index.ts';
import { startRealtimeResource } from '../src/features/workspace/realtimeResource.ts';

const flush = () => new Promise(resolve => setImmediate(resolve));
const ready = { resync: true, resources: [], types: [] };
const change = { resync: false, resources: [{ kind: 'order', id: 'o', version: 2 }], types: ['order.updated'] };
function setup(options = {}) {
  const handlers = new Set(), values = [], errors = [];
  let calls = 0, status = options.status ?? 'connecting';
  let pendingResync = options.pendingResync ?? false;
  const realtime = {
    getStatus: () => status,
    hasPendingResync: () => pendingResync,
    subscribe: listener => { handlers.add(listener); return () => handlers.delete(listener); },
  };
  const resource = startRealtimeResource({
    realtime, load: async () => { calls++; return options.load ? options.load() : calls; },
    apply: options.apply, matches: options.matches,
    visible: options.visible ?? (() => true),
    onSuccess: value => values.push(value), onError: error => errors.push(error),
  });
  return { resource, values, errors, get calls() { return calls; },
    emit: async batch => { if (batch.resync) { status = 'connected'; pendingResync = false; } await Promise.all([...handlers].map(listener => listener(batch))); },
    get subscribers() { return handlers.size; },
  };
}

test('REST starts immediately while websocket is still connecting, without periodic polling', async () => {
  const h = setup();
  await flush();
  assert.equal(h.calls, 1); assert.deepEqual(h.values, [1]);
  await flush(); assert.equal(h.calls, 1);
  h.resource.stop();
});

test('a pending websocket ready batch does not delay the first REST read', async () => {
  const h = setup({ status: 'connected', pendingResync: true });
  await flush(); assert.equal(h.calls, 1);
  h.resource.stop();
});

test('ready before the initial REST request starts safely shares that request', async () => {
  const h = setup();
  await h.emit(ready); assert.equal(h.calls, 1);
  h.resource.stop();
});

test('a screen mounted after ready loads immediately; genuine reconnect reads again', async () => {
  const h = setup({ status: 'connected' });
  await flush(); assert.equal(h.calls, 1);
  await h.emit(ready); assert.equal(h.calls, 2);
  assert.deepEqual(h.values, [1, 2]); h.resource.stop();
});

test('late ready reconciles data in the background without clearing the initial snapshot', async () => {
  const h = setup(); await flush();
  assert.equal(h.calls, 1);
  await h.emit(ready); assert.equal(h.calls, 2);
  h.resource.stop();
});

test('ready during an in-flight initial read serializes a fresh read without losing early data', async () => {
  let finish, count = 0;
  const h = setup({ load: () => ++count === 1 ? new Promise(resolve => { finish = resolve; }) : 'fresh' });
  await flush();
  const resync = h.emit(ready); await flush(); assert.equal(h.calls, 1);
  finish('old'); await resync;
  assert.equal(h.calls, 2); assert.deepEqual(h.values, ['old', 'fresh']);
  h.resource.stop();
});

test('new matching changes are applied after the baseline; unrelated events do not read', async () => {
  const applied = [];
  const h = setup({ matches: batch => batch.resources.some(r => r.kind === 'order'),
    apply: async (current, batch) => { applied.push(batch); return current + 10; } });
  await h.emit(ready);
  await h.emit({ ...change, resources: [{ kind: 'vehicle', id: 'v' }] });
  await h.emit(change);
  assert.equal(h.calls, 1); assert.equal(applied.length, 1);
  assert.deepEqual(h.values, [1, 11]); h.resource.stop();
});

test('failed ready rejects for realtime retry and the retry succeeds', async () => {
  let failing = true;
  const h = setup({ load: async () => { if (failing) throw new Error('offline'); return 'recovered'; } });
  await assert.rejects(h.emit(ready), /offline/);
  assert.equal(h.errors.length, 1); failing = false;
  await h.emit(ready); assert.deepEqual(h.values, ['recovered']);
  h.resource.stop();
});

test('hidden tabs defer reads until the visible reconnect', async () => {
  let visible = false;
  const h = setup({ visible: () => visible });
  await flush(); await h.emit(ready);
  assert.equal(h.calls, 0);
  visible = true; await h.emit(ready); assert.equal(h.calls, 1);
  h.resource.stop();
});

test('unmount or session change cancels queued reads and suppresses late responses', async () => {
  const idle = setup(); idle.resource.stop();
  assert.equal(idle.subscribers, 0);
  await idle.emit(ready); assert.equal(idle.calls, 0);
  let finish;
  const h = setup({ load: () => new Promise(resolve => { finish = resolve; }) });
  const request = h.emit(ready); await flush(); h.resource.stop();
  finish('previous session'); await request;
  assert.deepEqual(h.values, []);
});

test('shared GET transport loads three lists before websocket readiness, then reconciles in background', async () => {
  const session = { accessToken: 'test-only', refreshToken: 'test-only-refresh', accessTokenExpiresAt: '2099-01-01T00:00:00Z', refreshTokenExpiresAt: null };
  const storage = new ObservableSessionStorage({ load: async () => session, getAccessToken: async () => session.accessToken,
    save: async () => {}, clear: async () => {}, loadFirstLoginChallenge: async () => null,
    saveFirstLoginChallenge: async () => {}, clearFirstLoginChallenge: async () => {} });
  class Socket extends EventEmitter { connect() { return this; } disconnect() { return this; } }
  const socket = new Socket();
  const client = new RealtimeEventsClient({ origin: 'https://example.test', storage, batchMs: 1,
    auth: { ensureFreshAccessToken: async () => {}, refresh: async () => {} }, socketFactory: () => socket });
  const requests = [];
  const transport = new SingleFlightApiTransport({ request: async request => {
    requests.push(request.query); await flush(); return [];
  } });
  const load = query => () => transport.request({ method: 'GET', path: '/api/v1/orders', query });
  const resources = [];
  const successes = [];
  const attach = query => resources.push(startRealtimeResource({ realtime: client, load: load(query),
    onSuccess: data => successes.push(data), onError: assert.fail, visible: () => true }));
  try {
    attach({ lifecycle: 'operational' }); // order list
    attach({ lifecycle: 'operational' }); // notification baseline shares the GET
    attach({ status: 'completed', limit: 50 });
    attach({ status: 'cancelled', limit: 50 });
    client.start(); await flush(); await flush();
    assert.equal(requests.length, 3);
    assert.equal(successes.length, 4);
    let delivered;
    const readyDelivered = new Promise(resolve => { delivered = resolve; });
    const off = client.subscribe(() => { delivered(); });
    socket.emit('events.ready', { schemaVersion: 1 });
    await readyDelivered; await flush(); await flush();
    assert.equal(requests.length, 6);
    assert.equal(successes.length, 8);
    const expected = [{ lifecycle: 'operational' }, { status: 'completed', limit: 50 }, { status: 'cancelled', limit: 50 }];
    assert.deepEqual(requests, [...expected, ...expected]);
    off();
  } finally { resources.forEach(resource => resource.stop()); client.stop(); }
});
