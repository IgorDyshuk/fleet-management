import assert from 'node:assert/strict';
import test from 'node:test';
import { UserHistoryStore } from '../src/features/admin/UserHistoryStore.ts';

const user = { id: 'driver', role: 'driver', activity: [{ id: 'initial' }] };
function harness() {
  const calls = [];
  const service = {
    getUserById: async id => { calls.push(['detail', id]); return user; },
    listUserActivity: async id => { calls.push(['activity', id]); return [{ id: 'fresh' }]; },
  };
  return { calls, service, store: new UserHistoryStore(service) };
}

test('history opened from a loaded user card reuses activity without a request', async () => {
  const { store, calls } = harness();
  store.seed('driver', user, 0);
  await store.ensureLoaded('driver');
  await store.ensureLoaded('driver');
  assert.deepEqual(calls, []);
  assert.deepEqual(store.getEntry('driver').data, { role: 'driver', activity: user.activity });
});

test('manual history refresh reads activity only and shares simultaneous requests', async () => {
  const { store, calls } = harness();
  store.seed('driver', user, 0);
  const pending = store.refresh('driver');
  assert.equal(store.ensureLoaded('driver'), pending);
  await pending;
  assert.deepEqual(calls, [['activity', 'driver']]);
  assert.deepEqual(store.getEntry('driver').data.activity, [{ id: 'fresh' }]);
});

test('direct history entry reads the user once, then refreshes only activity', async () => {
  const { store, calls } = harness();
  await Promise.all([store.ensureLoaded('driver'), store.ensureLoaded('driver')]);
  await store.refresh('driver');
  assert.deepEqual(calls, [['detail', 'driver'], ['activity', 'driver']]);
});

test('user changes and resync refresh profile and role while ordinary activity events do not', async () => {
  const { store, calls, service } = harness();
  store.seed('driver', user, 0);
  store.invalidate('other', true);
  await store.ensureLoaded('driver');
  assert.deepEqual(calls, []);
  store.invalidate('driver');
  await store.ensureLoaded('driver');
  assert.deepEqual(calls, [['activity', 'driver']]);
  service.getUserById = async id => { calls.push(['detail', id]); return { ...user, role: 'logist' }; };
  store.invalidate(undefined, true);
  await store.ensureLoaded('driver');
  assert.equal(store.getEntry('driver').data.role, 'logist');
  assert.deepEqual(calls[1], ['detail', 'driver']);
});

test('legacy and mock adapters without history-only reads retain working refresh', async () => {
  const { store, service, calls } = harness();
  delete service.listUserActivity;
  store.seed('driver', user, 0);
  await store.refresh('driver');
  assert.deepEqual(calls, [['detail', 'driver']]);
});

test('a missing user is cached as not found rather than retried repeatedly', async () => {
  const { store, service, calls } = harness();
  service.getUserById = async id => { calls.push(id); return null; };
  await store.ensureLoaded('missing');
  await store.ensureLoaded('missing');
  assert.equal(store.getEntry('missing').data, null);
  assert.equal(store.getEntry('missing').stale, false);
  assert.deepEqual(calls, ['missing']);
});

test('failed history reads preserve cached activity and retry only explicitly', async () => {
  const { store, service } = harness();
  store.seed('driver', user, 0);
  let calls = 0;
  service.listUserActivity = async () => { calls++; throw new Error('offline'); };
  await store.refresh('driver');
  assert.equal(calls, 1);
  assert.equal(store.getEntry('driver').data.activity, user.activity);
  assert.equal(store.getEntry('driver').error.message, 'offline');
  assert.equal(store.getEntry('driver').loading, false);
  service.listUserActivity = async () => [];
  await store.refresh('driver');
  assert.equal(store.getEntry('driver').error, null);
  assert.deepEqual(store.getEntry('driver').data.activity, []);
});

test('invalidation rejects stale card seeds and reconciles an outstanding history read', async () => {
  const { store, service, calls } = harness();
  store.seed('driver', user, 0);
  let resolve;
  service.listUserActivity = () => new Promise(done => { resolve = done; });
  const pending = store.refresh('driver');
  const revision = store.getRevision('driver');
  store.invalidate('driver', true);
  store.seed('driver', { ...user, activity: [] }, revision);
  assert.equal(store.getEntry('driver').stale, true);
  resolve([{ id: 'old' }]);
  await pending;
  assert.deepEqual(calls, [['detail', 'driver']]);
  assert.equal(store.getEntry('driver').data.activity, user.activity);
});

test('background invalidation pauses reconciliation until foreground', async () => {
  const { store, calls } = harness();
  store.seed('driver', user, 0);
  store.setForeground(false);
  store.invalidate(undefined, true);
  await store.ensureLoaded('driver');
  assert.deepEqual(calls, []);
  store.setForeground(true);
  await store.ensureLoaded('driver');
  assert.deepEqual(calls, [['detail', 'driver']]);
});
