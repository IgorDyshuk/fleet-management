import assert from 'node:assert/strict';
import test from 'node:test';

import { OrderArchiveStore } from '../src/state/OrderArchiveStore.ts';

const order = (id, status = 'completed', updatedAt = '2026-09-20T10:00:00.000Z') => ({
  createdAt: '2026-09-20T08:00:00.000Z',
  customerName: `Клієнт ${id}`,
  destinationAddress: 'Адреса доставки',
  id,
  operationType: 'mortuary_pickup',
  orderNumber: `PF-${id}`,
  pickupAddress: 'Адреса подачі',
  priority: 'planned',
  scheduledAt: '2026-09-20T09:00:00.000Z',
  serviceClass: 'standard',
  status,
  updatedAt,
});

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((nextResolve, nextReject) => {
    resolve = nextResolve;
    reject = nextReject;
  });
  return { promise, reject, resolve };
};

test('targeted dispatcher completion refreshes only the completed archive', async () => {
  const calls = [];
  const store = new OrderArchiveStore({ listTerminalOrdersPage: async ({ status }) => {
    calls.push(status); return { items: [], nextCursor: null, hasMore: false, totalCount: 0 };
  } });
  await store.ensureLoaded('completed'); await store.ensureLoaded('cancelled');
  const cancelled = store.getEntry('cancelled'); calls.length = 0;
  store.ingest({ ...order('new'), version: 2 }, { targeted: true });
  await store.ensureLoaded('completed');
  assert.deepEqual(calls, ['completed']);
  assert.strictEqual(store.getEntry('cancelled'), cancelled);
});

test('targeted cancellation preserves the completed archive and uses server totals', async () => {
  const page = deferred(), calls = [];
  const store = new OrderArchiveStore({ listTerminalOrdersPage: async ({ status }) => {
    calls.push(status);
    if (calls.length > 2) return page.promise;
    return { items: [], nextCursor: null, hasMore: false, totalCount: 8 };
  } });
  await store.ensureLoaded('completed'); await store.ensureLoaded('cancelled');
  const completed = store.getEntry('completed');
  store.ingest({ ...order('outside-first-page', 'cancelled'), version: 4 }, { targeted: true });
  assert.equal(store.getEntry('cancelled').totalCount, 8);
  page.resolve({ items: [order('outside-first-page', 'cancelled')], nextCursor: null, hasMore: false, totalCount: 8 });
  await store.ensureLoaded('cancelled');
  assert.equal(store.getEntry('cancelled').totalCount, 8);
  assert.strictEqual(store.getEntry('completed'), completed);
  assert.deepEqual(calls, ['completed', 'cancelled', 'cancelled']);
});

test('targeted duplicate terminal versions do not re-fetch the archive', async () => {
  let calls = 0;
  const terminal = { ...order('known'), version: 5 };
  const store = new OrderArchiveStore({ listTerminalOrdersPage: async () => {
    calls++; return { items: [terminal], nextCursor: null, hasMore: false, totalCount: 1 };
  } });
  await store.ensureLoaded('completed');
  store.ingest(terminal, { targeted: true });
  store.ingest({ ...terminal, version: 4 }, { targeted: true });
  assert.equal(calls, 1);
});

test('archive store loads cursor pages, deduplicates ids and keeps the exact total', async () => {
  const calls = [];
  const service = {
    async listTerminalOrdersPage(options) {
      calls.push(options);
      if (!options.cursor) {
        return {
          hasMore: true,
          items: [order('2', 'completed', '2026-09-20T11:00:00.000Z'), order('1')],
          nextCursor: 'cursor-2',
          totalCount: 3,
        };
      }
      return {
        hasMore: false,
        items: [order('1'), order('0', 'completed', '2026-09-19T10:00:00.000Z')],
        nextCursor: null,
        totalCount: 3,
      };
    },
  };
  const store = new OrderArchiveStore(service);

  await store.ensureLoaded('completed', '', 50);
  await Promise.all([
    store.loadMore('completed'),
    store.loadMore('completed'),
  ]);

  const entry = store.getEntry('completed');
  assert.deepEqual(entry.items.map((item) => item.id), ['2', '1', '0']);
  assert.equal(entry.totalCount, 3);
  assert.equal(entry.hasMore, false);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].limit, 50);
  assert.equal(calls[1].cursor, 'cursor-2');
});

test('archive store upgrades an in-flight ten-card preview to a fifty-card first page', async () => {
  const preview = deferred();
  const calls = [];
  const store = new OrderArchiveStore({
    async listTerminalOrdersPage(options) {
      calls.push(options.limit);
      if (calls.length === 1) return preview.promise;
      return {
        hasMore: false,
        items: [order('full')],
        nextCursor: null,
        totalCount: 1,
      };
    },
  });

  const previewLoad = store.ensureLoaded('completed', '', 10);
  const fullLoad = store.ensureLoaded('completed', '', 50);
  preview.resolve({
    hasMore: true,
    items: [order('preview')],
    nextCursor: 'preview-cursor',
    totalCount: 51,
  });
  await Promise.all([previewLoad, fullLoad]);

  assert.deepEqual(calls, [10, 50]);
  assert.equal(store.getEntry('completed').pageSize, 50);
  assert.deepEqual(store.getEntry('completed').items.map((item) => item.id), ['full']);
});

test('an empty cancelled preview enters loading and error when expanded, without changing other filters', async () => {
  const fullPage = deferred();
  const calls = [];
  const store = new OrderArchiveStore({
    listTerminalOrdersPage({ limit }) {
      calls.push(limit);
      return limit === 10
        ? Promise.resolve({ hasMore: false, items: [], nextCursor: null, totalCount: 0 })
        : fullPage.promise;
    },
  });
  await store.ensureLoaded('cancelled', '', 10);
  assert.equal(store.getEntry('cancelled').status, 'success');
  const completed = store.getEntry('completed');
  const expanded = store.ensureLoaded('cancelled', '', 50);
  assert.equal(store.getEntry('cancelled').status, 'loading');
  assert.equal(store.getEntry('cancelled').items.length, 0);
  fullPage.reject(new Error('offline'));
  await expanded;
  assert.equal(store.getEntry('cancelled').status, 'error');
  assert.equal(store.getEntry('completed'), completed);
  assert.deepEqual(calls, [10, 50]);
});

test('archive refresh keeps stale cards visible after a failure', async () => {
  let fail = false;
  const service = {
    async listTerminalOrdersPage() {
      if (fail) throw new Error('offline');
      return { hasMore: false, items: [order('1')], nextCursor: null, totalCount: 1 };
    },
  };
  const store = new OrderArchiveStore(service);
  await store.ensureLoaded('completed');
  fail = true;
  await store.refresh('completed');

  const entry = store.getEntry('completed');
  assert.deepEqual(entry.items.map((item) => item.id), ['1']);
  assert.equal(entry.status, 'success');
  assert.equal(entry.stale, true);
  assert.match(entry.error.message, /offline/);
});

test('archive store ignores late responses after the session is deactivated', async () => {
  const response = deferred();
  const store = new OrderArchiveStore({
    listTerminalOrdersPage: () => response.promise,
  });
  const pending = store.ensureLoaded('cancelled');
  store.deactivate();
  response.resolve({
    hasMore: false,
    items: [order('late', 'cancelled')],
    nextCursor: null,
    totalCount: 1,
  });
  await pending;

  assert.deepEqual(store.getEntry('cancelled').items, []);
  assert.equal(store.getEntry('cancelled').status, 'idle');
});

test('terminal ingestion moves a cached id between statuses before revalidation', async () => {
  let cancelled = [order('1', 'cancelled')];
  let completed = [];
  const service = {
    async listTerminalOrdersPage({ status }) {
      const items = status === 'cancelled' ? cancelled : completed;
      return { hasMore: false, items, nextCursor: null, totalCount: items.length };
    },
  };
  const store = new OrderArchiveStore(service);
  await Promise.all([
    store.ensureLoaded('cancelled'),
    store.ensureLoaded('completed'),
  ]);
  completed = [order('1', 'completed', '2026-09-20T12:00:00.000Z')];
  cancelled = [];
  store.ingest(completed[0]);
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(store.getEntry('cancelled').items, []);
  assert.deepEqual(store.getEntry('completed').items.map((item) => item.id), ['1']);
  assert.equal(store.getEntry('completed').totalCount, 1);
});

test('terminal ingestion ignores an older page and revalidates after it finishes', async () => {
  const oldPage = deferred();
  let calls = 0;
  const store = new OrderArchiveStore({
    async listTerminalOrdersPage() {
      calls += 1;
      if (calls === 1) return oldPage.promise;
      return { hasMore: false, items: [order('new')], nextCursor: null, totalCount: 1 };
    },
  });
  const pending = store.ensureLoaded('completed');
  store.ingest(order('new'));
  oldPage.resolve({ hasMore: false, items: [], nextCursor: null, totalCount: 0 });
  await pending;
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(calls, 2);
  assert.deepEqual(store.getEntry('completed').items.map((item) => item.id), ['new']);
  assert.equal(store.getEntry('completed').stale, false);
});

test('passive completed detail reads do not reload either archive, including cards outside loaded pages', async () => {
  const calls = [];
  const terminal = { ...order('known'), version: 5 };
  const store = new OrderArchiveStore({ listTerminalOrdersPage: async ({ status }) => {
    calls.push(status);
    return { items: status === 'completed' ? [terminal] : [], nextCursor: null, hasMore: false, totalCount: 1 };
  } });
  await store.ensureLoaded('completed'); await store.ensureLoaded('cancelled');
  const completed = store.getEntry('completed');
  const cancelled = store.getEntry('cancelled');
  calls.length = 0;
  store.ingest(terminal, { targeted: true, passiveRead: true });
  store.ingest({ ...order('outside-page'), version: 3 }, { targeted: true, passiveRead: true });
  assert.deepEqual(calls, []);
  assert.strictEqual(store.getEntry('completed'), completed);
  assert.strictEqual(store.getEntry('cancelled'), cancelled);
});

test('a passive read with a newer cached card version refreshes only its affected archive', async () => {
  const calls = [];
  let terminal = { ...order('known'), version: 5 };
  const store = new OrderArchiveStore({ listTerminalOrdersPage: async ({ status }) => {
    calls.push(status);
    return { items: status === 'completed' ? [terminal] : [], nextCursor: null, hasMore: false, totalCount: 1 };
  } });
  await store.ensureLoaded('completed'); await store.ensureLoaded('cancelled');
  calls.length = 0;
  terminal = { ...terminal, version: 6, customerName: 'Updated' };
  store.ingest(terminal, { targeted: true, passiveRead: true });
  await store.ensureLoaded('completed');
  assert.deepEqual(calls, ['completed']);
  assert.equal(store.getEntry('completed').items[0].customerName, 'Updated');
});

test('a realtime write still refreshes an archive after a passive read discovered an uncached card', async () => {
  const calls = [];
  const store = new OrderArchiveStore({ listTerminalOrdersPage: async ({ status }) => {
    calls.push(status);
    return { items: [], nextCursor: null, hasMore: false, totalCount: 0 };
  } });
  await store.ensureLoaded('completed'); await store.ensureLoaded('cancelled');
  calls.length = 0;
  const terminal = { ...order('outside-page', 'cancelled'), version: 2 };
  store.ingest(terminal, { targeted: true, passiveRead: true });
  assert.deepEqual(calls, []);
  store.ingest(terminal, { targeted: true });
  await store.ensureLoaded('cancelled');
  assert.deepEqual(calls, ['cancelled']);
});
