import assert from 'node:assert/strict';
import test from 'node:test';
import { AdminReturnRefreshTracker } from '../src/features/admin/AdminReturnRefreshTracker.ts';

test('read-only return and irrelevant events require no reads', () => {
  const t = new AdminReturnRefreshTracker(); t.focus(); t.blur(true);
  t.receive(['device', 'session']);
  assert.deepEqual([...t.focus()], []);
});
test('changes while away refresh only affected sections, once', () => {
  const t = new AdminReturnRefreshTracker(); t.focus(); t.blur(true);
  t.receive(['order']); t.receive(['order']);
  assert.deepEqual([...t.focus()], ['overview']);
  t.blur(true); t.receive(['vehicle']);
  assert.deepEqual([...t.focus()].sort(), ['overview', 'vehicles']);
  t.blur(true); t.receive(['user']);
  assert.deepEqual([...t.focus()].sort(), ['overview', 'users', 'vehicles']);
  t.blur(true); assert.equal(t.focus().size, 0);
});
test('local writes, resync, and unavailable realtime retain complete recovery', () => {
  for (const action of [t => t.invalidateAll(), t => t.receive([], true), t => t.blur(false)]) {
    const t = new AdminReturnRefreshTracker(); t.focus(); t.blur(true); action(t);
    assert.deepEqual([...t.focus()].sort(), ['overview', 'users', 'vehicles']);
  }
});
test('focused events remain owned by normal screen subscriptions', () => {
  const t = new AdminReturnRefreshTracker(); t.focus(); t.receive(['user']); t.invalidateAll();
  t.blur(true); assert.equal(t.focus().size, 0);
});

test('screen tracks external and local writes while away and keeps return reads conditional', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/features/admin/AdminScreen.tsx', import.meta.url), 'utf8');
  assert.match(source, /tracker\.receive\(batch\.resources\.map/);
  assert.match(source, /realtime\?\.subscribeStatus/);
  assert.match(source, /adminOverviewService\.subscribe\?\.\(\(\) => tracker\.invalidateAll\(\)\)/);
  assert.ok(source.includes("if (dirty.has('users')) refreshAdminUsers()"));
  assert.ok(source.includes("if (dirty.has('vehicles')) refreshAdminVehicles()"));
  assert.ok(source.includes("const overviewRefresh = dirty.has('overview')"));
});
