import assert from 'node:assert/strict';
import test from 'node:test';
import { DriverBootstrapCoordinator } from '../src/state/DriverBootstrapCoordinator.ts';

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

const createCoordinator = read => {
  const coordinator = new DriverBootstrapCoordinator();
  return {
    initial: generation => coordinator.initial(generation, read),
    baseline: (generation, wait) => coordinator.baseline(generation, wait, read),
    resync: generation => coordinator.resync(generation, read),
    clear: () => coordinator.clear(),
  };
};

test('initial UI and notification preparation share one read without waiting for a socket', async () => {
  let reads = 0;
  const sync = createCoordinator(async () => ++reads);
  assert.deepEqual(await Promise.all([sync.initial(0), sync.baseline(0, false)]), [1, 1]);
  assert.equal(reads, 1);
});

test('resume notification baseline shares the fresh resync read and does not start an earlier one', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let reads = 0;
  const sync = createCoordinator(async () => ++reads);
  t.after(() => sync.clear());
  await sync.initial(0);
  const baseline = sync.baseline(2, true);
  assert.equal(reads, 1);
  assert.equal(sync.baseline(2, true), baseline);
  const resync = sync.resync(2);
  assert.equal(await baseline, 2);
  assert.equal(await resync, 2);
  t.mock.timers.tick(10_000);
  assert.equal(reads, 2);
});

test('resync arriving before the baseline is registered can serve that baseline', async () => {
  let reads = 0;
  const sync = createCoordinator(async () => ++reads);
  await sync.resync(2);
  assert.equal(await sync.baseline(2, true), 1);
  assert.equal(reads, 1);
});

test('missing realtime has a bounded wait and falls back to HTTP', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let reads = 0;
  const sync = createCoordinator(async () => ++reads);
  t.after(() => sync.clear());
  const baseline = sync.baseline(2, true);
  t.mock.timers.tick(1_499);
  assert.equal(reads, 0);
  t.mock.timers.tick(1);
  assert.equal(await baseline, 1);
});

test('a late resync still reads fresh data after the fallback, never suppressing catch-up', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let reads = 0;
  const sync = createCoordinator(async () => ++reads);
  const baseline = sync.baseline(2, true);
  t.mock.timers.tick(1_500);
  assert.equal(await baseline, 1);
  assert.equal(await sync.resync(2), 2);
});

test('a pre-background response cannot replace the next foreground baseline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const oldRead = deferred();
  let reads = 0;
  const sync = createCoordinator(() => ++reads === 1 ? oldRead.promise : Promise.resolve('fresh'));
  const initial = sync.initial(0);
  sync.clear();
  const baseline = sync.baseline(2, true);
  oldRead.resolve('old');
  assert.equal(await initial, 'old');
  await sync.resync(2);
  assert.equal(await baseline, 'fresh');
  assert.equal(reads, 2);
});

test('suspending cancels a waiting baseline without launching background HTTP', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let reads = 0;
  const sync = createCoordinator(async () => ++reads);
  const rejection = assert.rejects(sync.baseline(2, true), /interrupted/);
  sync.clear();
  await rejection;
  t.mock.timers.tick(10_000);
  assert.equal(reads, 0);
});

test('each new reconnect in the same foreground performs a new fresh read', async () => {
  let reads = 0;
  const sync = createCoordinator(async () => ++reads);
  assert.equal(await sync.resync(2), 1);
  assert.equal(await sync.resync(2), 2);
  assert.equal(await sync.baseline(2, true), 2);
});

test('failed resync cannot fall back to cached data from before that resync', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let reads = 0;
  const sync = createCoordinator(async () => {
    if (++reads === 2) throw new Error('offline');
    return reads;
  });
  assert.equal(await sync.initial(2), 1);
  await assert.rejects(sync.resync(2), /offline/);
  const baseline = sync.baseline(2, true);
  t.mock.timers.tick(1_500);
  assert.equal(await baseline, 3);
});

test('failed initial reads are retried instead of cached forever', async () => {
  let reads = 0;
  const sync = createCoordinator(async () => {
    if (++reads === 1) throw new Error('offline');
    return 'fresh';
  });
  await assert.rejects(sync.initial(0), /offline/);
  assert.equal(await sync.initial(0), 'fresh');
});


test('explicit push refresh releases resume baseline immediately without a socket or timer', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const coordinator = new DriverBootstrapCoordinator();
  t.after(() => coordinator.clear());
  let reads = 0;
  const pending = deferred();
  const read = () => { reads++; return pending.promise; };
  const baseline = coordinator.baseline(4, true, read);
  assert.equal(reads, 0);
  const refresh = coordinator.resync(4, read);
  assert.equal(reads, 1);
  pending.resolve({ trips: ['new-offer'] });
  assert.deepEqual(await baseline, { trips: ['new-offer'] });
  assert.equal(await refresh, await baseline);
  t.mock.timers.tick(1500);
  assert.equal(reads, 1);
});
