import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '../../../packages/api-client/src/index.ts';
import { appendArchivePage, archiveNeedsRefresh, currentArchivePagination, patchOperationalOrders, readChangedOrder, readOrderChanges } from '../src/features/workspace/orderEventUpdates.ts';
import { startRealtimeResource } from '../src/features/workspace/realtimeResource.ts';
import { sumOrderCounts } from '../src/features/workspace/orderListSummary.ts';

const order = (id, status = 'assigned', version = 1) => ({ id, status, version });
const event = (...ids) => ({ resync: false, types: ['order.updated'], resources: ids.map(id => ({ kind: 'order', id })) });
const changed = item => ({ id: item.id, order: item });
const flush = () => new Promise(resolve => setImmediate(resolve));

test('one batch shares one detail GET across concurrent and delayed consumers', async () => {
  const calls = [];
  const service = { getOrder: async id => { calls.push(id); return order(id); } };
  const batch = event('o', 'o');
  batch.resources.push({ kind: 'vehicle', id: 'v' });
  const [a, b] = await Promise.all([readOrderChanges(service, batch), readOrderChanges(service, batch)]);
  assert.strictEqual(a, b);
  assert.equal((await readChangedOrder(service, batch, 'o')).id, 'o');
  assert.deepEqual(calls, ['o']);
  await readOrderChanges(service, event('o'));
  assert.deepEqual(calls, ['o', 'o']); // another event must not reuse an old snapshot
});

test('failed canonical reads can retry the same batch; auth errors are not treated as deletion', async () => {
  let failing = true, calls = 0;
  const error = new ApiError({ kind: 'unauthorized', code: 'SESSION_REVOKED', message: 'revoked' });
  const service = { getOrder: async id => { calls++; if (failing) throw error; return order(id); } };
  const batch = event('o');
  await assert.rejects(readOrderChanges(service, batch), error);
  failing = false;
  assert.equal((await readOrderChanges(service, batch))[0].order.id, 'o');
  assert.equal(calls, 2);
});

test('batch snapshots are isolated between backend service instances', async () => {
  const batch = event('o');
  const first = { getOrder: async id => order(id, 'assigned', 1) };
  const second = { getOrder: async id => order(id, 'completed', 2) };
  assert.equal((await readOrderChanges(first, batch))[0].order.status, 'assigned');
  assert.equal((await readOrderChanges(second, batch))[0].order.status, 'completed');
});

test('404 removes the operational card, reconciles archives and preserves detail error', async () => {
  const error = new ApiError({ kind: 'not_found', code: 'ORDER_NOT_FOUND', status: 404, message: 'missing' });
  const service = { getOrder: async () => { throw error; } };
  const batch = event('gone');
  const changes = await readOrderChanges(service, batch);
  assert.deepEqual(patchOperationalOrders([order('gone'), order('keep')], changes), [order('keep')]);
  assert.equal(archiveNeedsRefresh('completed', [], changes), true);
  assert.equal(archiveNeedsRefresh('cancelled', [], changes), true);
  await assert.rejects(readChangedOrder(service, batch, 'gone'), error);
});

test('large event batches keep canonical read concurrency at two', async () => {
  let running = 0, maximum = 0;
  const service = { getOrder: async id => { maximum = Math.max(maximum, ++running); await flush(); running--; return order(id); } };
  const changes = await readOrderChanges(service, event(...Array.from({ length: 9 }, (_, i) => String(i))));
  assert.equal(maximum, 2); assert.equal(changes.length, 9);
});

test('failed batches settle their in-flight workers before permitting a retry', async () => {
  let finish, settled = false;
  const seen = [];
  const service = { getOrder: async id => {
    seen.push(id);
    if (id === 'bad') throw new Error('offline');
    return new Promise(resolve => { finish = () => resolve(order(id)); });
  } };
  const request = readOrderChanges(service, event('bad', 'pending', 'not-started'));
  const rejected = assert.rejects(request, /offline/).then(() => { settled = true; });
  await flush(); assert.equal(settled, false);
  finish(); await rejected;
  assert.deepEqual(seen, ['bad', 'pending']);
});

test('operational patches update/add/remove only affected orders and reject stale versions', () => {
  const initial = [order('a'), order('b'), order('newer', 'assigned', 5)];
  const patched = patchOperationalOrders(initial, [changed(order('a', 'in_progress', 2)), changed(order('new')), changed(order('b', 'completed', 2)), changed(order('newer', 'cancelled', 4))]);
  assert.deepEqual(patched, [order('a', 'in_progress', 2), order('newer', 'assigned', 5), order('new')]);
  assert.strictEqual(patched[1], initial[2]);
});

test('active edits do not invalidate either archive; terminal changes target the matching archive', () => {
  const active = [changed(order('o', 'assigned', 2))];
  assert.equal(archiveNeedsRefresh('completed', [], active), false);
  assert.equal(archiveNeedsRefresh('cancelled', [], active), false);
  const completion = [changed(order('o', 'completed', 3))];
  assert.equal(archiveNeedsRefresh('completed', [], completion), true);
  assert.equal(archiveNeedsRefresh('cancelled', [], completion), false);
  const cancellation = [changed(order('o', 'cancelled', 4))];
  assert.equal(archiveNeedsRefresh('completed', [], cancellation), false);
  assert.equal(archiveNeedsRefresh('cancelled', [], cancellation), true);
});

test('archive reconciles changed search/order membership, including cards from later pages', () => {
  const loaded = [order('archived', 'completed', 1)];
  assert.equal(archiveNeedsRefresh('completed', loaded, [changed(order('archived', 'completed', 2))]), true);
  assert.equal(archiveNeedsRefresh('completed', loaded, [changed(order('archived', 'assigned', 2))]), true);
  assert.equal(archiveNeedsRefresh('completed', loaded, [changed(order('archived', 'completed', 1))]), false);
  assert.equal(archiveNeedsRefresh('completed', loaded, [changed(order('archived', 'completed', 0))]), false);
});

test('new archive snapshot hides stale extra pages and ignores their late responses', () => {
  const oldPage = { generation: 1, items: [order('old', 'completed')], nextCursor: 'opaque-old', hasMore: true };
  assert.strictEqual(currentArchivePagination(1, oldPage), oldPage);
  assert.equal(currentArchivePagination(2, oldPage), null);
  const incoming = { items: [order('late', 'completed')], nextCursor: 'late-cursor', hasMore: true };
  assert.strictEqual(appendArchivePage(oldPage, incoming, 1, 2), oldPage);
  const fresh = appendArchivePage(oldPage, { ...incoming, nextCursor: null, hasMore: false }, 2, 2);
  assert.deepEqual(fresh.items, incoming.items);
  assert.equal(fresh.hasMore, false); assert.equal(fresh.nextCursor, null);
});

test('terminal transition preserves overall total when server archive count advances', () => {
  const active = [order('o')];
  assert.equal(sumOrderCounts(active.length, { completed: 35, cancelled: 32 }), 68);
  const next = patchOperationalOrders(active, [changed(order('o', 'completed', 2))]);
  assert.equal(sumOrderCounts(next.length, { completed: 36, cancelled: 32 }), 68);
});

test('realtime consumers share one GET for an edit and reload only completed archive on completion', async () => {
  const handlers = new Set(), resources = [], results = new Map(), calls = [];
  let canonical = order('o');
  const realtime = { getStatus: () => 'connecting', hasPendingResync: () => false,
    subscribe: fn => { handlers.add(fn); return () => handlers.delete(fn); } };
  const service = {
    getOrder: async id => { calls.push(`detail:${id}`); return { ...canonical }; },
    listOperationalOrders: async () => { calls.push('operational'); return canonical.status === 'completed' ? [] : [{ ...canonical }]; },
    listTerminalOrdersPage: async ({ status, search }) => { calls.push(`archive:${status}:${search}`); return { items: canonical.status === status ? [{ ...canonical }] : [], totalCount: canonical.status === status ? 1 : 0, hasMore: false, nextCursor: null }; },
  };
  const attach = (name, load, apply) => resources.push(startRealtimeResource({ realtime, load, apply,
    onSuccess: value => results.set(name, value), onError: assert.fail, visible: () => true }));
  const emit = batch => Promise.all([...handlers].map(fn => fn(batch)));
  attach('active', () => service.listOperationalOrders(), async (current, batch) => patchOperationalOrders(current, await readOrderChanges(service, batch)));
  for (const status of ['completed', 'cancelled']) {
    const load = () => service.listTerminalOrdersPage({ status, search: 'server-search' });
    attach(status, load, async (current, batch) => archiveNeedsRefresh(status, current.items, await readOrderChanges(service, batch)) ? load() : current);
  }
  attach('detail', () => service.getOrder('o'), (_, batch) => readChangedOrder(service, batch, 'o'));
  attach('notifications', () => service.listOperationalOrders(), (_, batch) => readOrderChanges(service, batch));
  try {
    await emit({ resync: true, resources: [], types: [] }); calls.length = 0;
    canonical = order('o', 'assigned', 2);
    await emit(event('o'));
    assert.deepEqual(calls, ['detail:o']);
    assert.equal(results.get('detail').version, 2);
    assert.equal(results.get('active')[0].version, 2);
    calls.length = 0; canonical = order('o', 'completed', 3);
    await emit(event('o'));
    assert.deepEqual(calls, ['detail:o', 'archive:completed:server-search']);
    assert.equal(results.get('active').length, 0);
    assert.equal(results.get('completed').totalCount, 1);
    assert.equal(results.get('cancelled').totalCount, 0);
  } finally { resources.forEach(resource => resource.stop()); }
});
