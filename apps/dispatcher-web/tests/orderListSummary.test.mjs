import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadOperationalOrderList, sumOrderCounts } from '../src/features/workspace/orderListSummary.ts';

test('operational loading makes one request and never fetches archive counters', async () => {
  let calls = 0;
  const orders = [{ id: 'active-1' }];
  const result = await loadOperationalOrderList({
    listOperationalOrders: async () => { calls++; return orders; },
    listTerminalOrdersPage: () => assert.fail('No count-only archive requests'),
  });
  assert.equal(calls, 1);
  assert.deepEqual(result, { orders });
});

test('total uses server archive totals, not the number of loaded cards', () => {
  assert.equal(sumOrderCounts(4, { completed: 235, cancelled: 132 }), 371);
  assert.equal(sumOrderCounts(0, { completed: 0, cancelled: 0 }), 0);
});

test('an incomplete or failed list cannot produce a misleading overall total', () => {
  assert.equal(sumOrderCounts(undefined, { completed: 35, cancelled: 32 }), null);
  assert.equal(sumOrderCounts(4, { completed: null, cancelled: 32 }), null);
  assert.equal(sumOrderCounts(4, { completed: 35, cancelled: null }), null);
  assert.equal(sumOrderCounts(4, { completed: null, cancelled: null }), null);
});

test('new operational orders and terminal transitions recompute without double-counting', () => {
  assert.equal(sumOrderCounts(4, { completed: 35, cancelled: 32 }), 71);
  assert.equal(sumOrderCounts(5, { completed: 35, cancelled: 32 }), 72);
  assert.equal(sumOrderCounts(4, { completed: 36, cancelled: 32 }), 72);
  assert.equal(sumOrderCounts(3, { completed: 36, cancelled: 33 }), 72);
});

test('a retry can recover a total from the already loaded archive pages', () => {
  assert.equal(sumOrderCounts(4, { completed: null, cancelled: 32 }), null);
  assert.equal(sumOrderCounts(4, { completed: 35, cancelled: 32 }), 71);
});

test('list wiring reuses archive page totals and excludes searches and stale errors', () => {
  const source = readFileSync(new URL('../src/features/workspace/OrderList.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /limit:\s*1\b/);
  assert.match(source, /const load = useCallback\(\(\) => loadOperationalOrderList\(service\)/);
  assert.equal((source.match(/onCount=\{onArchiveCount\}/g) ?? []).length, 2);
  assert.match(source, /!route\.query && result\.status === 'success' && result\.refreshError == null \? result\.data\.totalCount : null/);
  assert.match(source, /return \(\) => onCount\(status, null\)/);
  assert.match(source, /archiveCounts\.service === service/);
});
