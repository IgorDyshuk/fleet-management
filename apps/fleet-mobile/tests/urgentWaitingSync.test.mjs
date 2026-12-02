import assert from 'node:assert/strict';
import test from 'node:test';
import { UrgentWaitingSync } from '../src/features/logist/urgentWaitingSync.ts';

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
function harness(t, connected = true) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const received = [];
  let reads = 0;
  const sync = new UrgentWaitingSync({
    foreground: true, connected,
    read: async () => ++reads,
    receive: value => received.push(value),
  });
  t.after(() => sync.dispose());
  return { sync, received, reads: () => reads };
}

test('healthy realtime needs one initial read and no periodic HTTP reads', async t => {
  const h = harness(t);
  h.sync.start(); await flush();
  t.mock.timers.tick(60_000); await flush();
  assert.equal(h.reads(), 1);
  assert.deepEqual(h.received, [1]);
});

test('fallback runs only in foreground, reconciles on recovery, stops on blur', async t => {
  const h = harness(t, false);
  h.sync.start(); await flush();
  t.mock.timers.tick(2_000); await flush();
  assert.equal(h.reads(), 2);
  h.sync.update(false, false);
  t.mock.timers.tick(20_000); await flush();
  assert.equal(h.reads(), 2);
  h.sync.update(true, false); await flush();
  assert.equal(h.reads(), 3);
  h.sync.update(true, true); await flush();
  assert.equal(h.reads(), 4);
  t.mock.timers.tick(20_000); await flush();
  assert.equal(h.reads(), 4);
  h.sync.dispose();
  h.sync.update(true, false);
  t.mock.timers.tick(20_000); await flush();
  assert.equal(h.reads(), 4);
});

test('recovery during an outstanding read waits then performs a fresh read', async t => {
  const h = harness(t);
  h.sync.dispose();
  const requests = [];
  const received = [];
  const sync = new UrgentWaitingSync({ foreground: true, connected: false,
    read: () => new Promise(resolve => requests.push(resolve)),
    receive: value => received.push(value),
  });
  t.after(() => sync.dispose());
  sync.start();
  t.mock.timers.tick(20_000);
  assert.equal(requests.length, 1);
  sync.update(true, true);
  requests[0]('old'); await flush();
  assert.deepEqual(received, []);
  assert.equal(requests.length, 2);
  requests[1]('fresh'); await flush();
  assert.deepEqual(received, ['fresh']);
  sync.update(true, false);
  t.mock.timers.tick(2_000);
  sync.dispose();
  requests[2]('after blur'); await flush();
  assert.deepEqual(received, ['fresh']);
});

test('failed reads retain the screen and back off without overlapping requests', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let reads = 0;
  const sync = new UrgentWaitingSync({ foreground: true, connected: false,
    read: async () => { reads++; throw new Error('offline'); },
    receive: () => assert.fail('no successful response'),
  });
  t.after(() => sync.dispose());
  sync.start(); await flush();
  t.mock.timers.tick(2_000); await flush();
  assert.equal(reads, 1);
  t.mock.timers.tick(2_000); await flush();
  assert.equal(reads, 2);
  t.mock.timers.tick(7_999); await flush();
  assert.equal(reads, 2);
  t.mock.timers.tick(1); await flush();
  assert.equal(reads, 3);
});

test('foreground reconciliation explicitly requests fresh data after an old read settled in background', async t => {
  const h = harness(t);
  h.sync.dispose();
  const requests = [];
  const received = [];
  const sync = new UrgentWaitingSync({ foreground: true, connected: false,
    read: fresh => new Promise(resolve => requests.push({ fresh, resolve })),
    receive: value => received.push(value),
  });
  t.after(() => sync.dispose());
  sync.start();
  assert.equal(requests[0].fresh, false);
  sync.update(true, true);
  sync.update(false, false);
  requests[0].resolve('before background'); await flush();
  sync.update(true, true);
  assert.equal(requests[1].fresh, true);
  requests[1].resolve('current'); await flush();
  assert.equal(requests.length, 2);
  assert.deepEqual(received, ['current']);
});

test('failed initial HTTP read retries even when the socket is connected, then becomes idle', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let reads = 0;
  const received = [];
  const sync = new UrgentWaitingSync({ foreground: true, connected: true,
    read: async () => { if (++reads === 1) throw new Error('temporary HTTP failure'); return 'pending'; },
    receive: value => received.push(value),
  });
  t.after(() => sync.dispose());
  sync.start(); await flush();
  t.mock.timers.tick(4_000); await flush();
  assert.deepEqual(received, ['pending']);
  t.mock.timers.tick(60_000); await flush();
  assert.equal(reads, 2);
});
