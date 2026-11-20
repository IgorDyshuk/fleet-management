import assert from 'node:assert/strict';
import test from 'node:test';
import { startPolling } from '../src/features/workspace/polling.ts';

const flush = () => new Promise((resolve) => setImmediate(resolve));
function timers() {
  let nextId = 0;
  const pending = new Map();
  return {
    pending,
    setTimer(callback, delay) { const id = ++nextId; pending.set(id, { callback, delay }); return id; },
    clearTimer(id) { pending.delete(id); },
    tick() { const [id, timer] = pending.entries().next().value; pending.delete(id); timer.callback(); },
  };
}

test('polling never overlaps reads, pauses when hidden and refreshes on return', async () => {
  const clock = timers();
  let visible = true;
  let calls = 0;
  let resolve;
  const results = [];
  const polling = startPolling({
    load: () => { calls += 1; return new Promise((done) => { resolve = done; }); },
    onSuccess: (value) => results.push(value), onError: assert.fail,
    intervalMs: 2000, visible: () => visible, ...clock,
  });
  polling.refresh();
  assert.equal(calls, 1);
  resolve('first'); await flush();
  assert.equal([...clock.pending.values()][0].delay, 2000);
  visible = false; polling.pause();
  assert.equal(clock.pending.size, 0);
  polling.refresh(); assert.equal(calls, 1);
  visible = true; polling.refresh(); assert.equal(calls, 2);
  resolve('second'); await flush();
  assert.deepEqual(results, ['first', 'second']);
  polling.stop(); assert.equal(clock.pending.size, 0);
});

test('failed polling backs off and restores normal interval after recovery', async () => {
  const clock = timers();
  let fail = true;
  let errors = 0;
  const polling = startPolling({
    load: async () => { if (fail) throw new Error('offline'); return 'ok'; },
    onSuccess: () => {}, onError: () => { errors += 1; },
    intervalMs: 2000, visible: () => true, ...clock,
  });
  await flush(); assert.equal([...clock.pending.values()][0].delay, 4000);
  clock.tick(); await flush(); assert.equal([...clock.pending.values()][0].delay, 8000);
  fail = false; clock.tick(); await flush();
  assert.equal([...clock.pending.values()][0].delay, 2000);
  assert.equal(errors, 2); polling.stop();
});

test('stopped polling ignores an outstanding response and never schedules another read', async () => {
  const clock = timers();
  let resolve;
  let updates = 0;
  const polling = startPolling({
    load: () => new Promise((done) => { resolve = done; }),
    onSuccess: () => { updates += 1; }, onError: assert.fail,
    intervalMs: 2000, visible: () => true, ...clock,
  });
  polling.stop(); resolve('late'); await flush();
  assert.equal(updates, 0); assert.equal(clock.pending.size, 0);
});
