import assert from 'node:assert/strict';
import test from 'node:test';
import { DriverCommandReconciliation } from '../src/state/DriverCommandReconciliation.ts';

const resources = [
  { kind: 'order', id: 'order-1', version: 3 },
  { kind: 'shift', id: 'shift-1', version: 1 },
  { kind: 'driver_trip', id: 'trip-1', version: 2 },
];
const batch = (items = resources, resync = false) => ({ resources: items, resync, types: ['order.updated'] });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const coordinator = () => new DriverCommandReconciliation(snapshot => snapshot.resources);

test('a delayed command event covered by the post-command snapshot needs no second bootstrap', async () => {
  const sync = coordinator();
  await sync.track(Promise.resolve({ resources }), 0);
  assert.equal(await sync.hasReconciled(batch(), 0), true);
  assert.equal(await sync.hasReconciled(batch([{ ...resources[0], version: 2 }]), 0), true);
});

test('newer external changes, unknown resources and unversioned events still require a read', async () => {
  const sync = coordinator();
  await sync.track(Promise.resolve({ resources }), 0);
  for (const items of [
    [{ ...resources[0], version: 4 }],
    [{ kind: 'order', id: 'external-order', version: 1 }],
    [{ kind: 'order', id: 'order-1' }],
    [resources[0], { kind: 'vehicle', id: 'unknown', version: 2 }],
    [],
  ]) assert.equal(await sync.hasReconciled(batch(items), 0), false);
});

test('an event during post-command loading waits for that read and checks its actual versions', async () => {
  const sync = coordinator();
  const read = deferred();
  const command = sync.track(read.promise, 0);
  let settled = false;
  const event = sync.hasReconciled(batch(), 0).then(result => { settled = true; return result; });
  await Promise.resolve();
  assert.equal(settled, false);
  read.resolve({ resources });
  await command;
  assert.equal(await event, true);
});

test('an event not covered by a pending read is not swallowed', async () => {
  const sync = coordinator();
  const read = deferred();
  const command = sync.track(read.promise, 0);
  const event = sync.hasReconciled(batch([{ ...resources[0], version: 4 }]), 0);
  read.resolve({ resources });
  await command;
  assert.equal(await event, false);
});

test('a failed post-command read cannot suppress an event or hide its recovery read', async () => {
  const sync = coordinator();
  const read = deferred();
  const command = sync.track(read.promise, 0);
  const event = sync.hasReconciled(batch(), 0);
  read.reject(new Error('offline'));
  await assert.rejects(command, /offline/);
  assert.equal(await event, false);
  assert.equal(await sync.hasReconciled(batch(), 0), false);
});

test('resync clears evidence, including an in-flight command read', async () => {
  const sync = coordinator();
  const read = deferred();
  const command = sync.track(read.promise, 0);
  assert.equal(await sync.hasReconciled(batch(resources, true), 0), false);
  read.resolve({ resources });
  await command;
  assert.equal(await sync.hasReconciled(batch(), 0), false);
});

test('foreground and session generations cannot reuse the previous command evidence', async () => {
  const sync = coordinator();
  await sync.track(Promise.resolve({ resources }), 0);
  assert.equal(await sync.hasReconciled(batch(), 1), false);
  sync.clear();
  assert.equal(await sync.hasReconciled(batch(), 0), false);
});

test('an older overlapping command read cannot replace newer evidence', async () => {
  const sync = coordinator();
  const oldRead = deferred();
  const first = sync.track(oldRead.promise, 0);
  const latestResources = [{ ...resources[0], version: 5 }];
  await sync.track(Promise.resolve({ resources: latestResources }), 0);
  oldRead.resolve({ resources });
  await first;
  assert.equal(await sync.hasReconciled(batch(latestResources), 0), true);
});

test('adapters without version metadata continue using ordinary realtime reads', async () => {
  const sync = new DriverCommandReconciliation(() => []);
  await sync.track(Promise.resolve({}), 0);
  assert.equal(await sync.hasReconciled(batch(), 0), false);
});
