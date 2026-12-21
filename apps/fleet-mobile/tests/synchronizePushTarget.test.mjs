import assert from 'node:assert/strict';
import test from 'node:test';
import { NotificationPresentationLifecycle } from '../src/state/notificationPresentationLifecycle.ts';
import { synchronizePushTarget } from '../src/state/synchronizePushTarget.ts';
const deferred = () => {
  let resolve;
  const promise = new Promise(yes => { resolve = yes; });
  return { promise, resolve };
};
for (const role of ['driver', 'logist', 'dispatcher', 'admin']) {
  test(`${role}: target opens without waiting for unrelated baseline; banners stay blocked`, async () => {
    const lifecycle = new NotificationPresentationLifecycle(true);
    const baseline = deferred();
    const target = deferred();
    lifecycle.register('unrelated data', () => baseline.promise);
    const result = synchronizePushTarget(lifecycle, () => target.promise);
    let opened = false;
    void result.then(() => { opened = true; });
    await Promise.resolve();
    assert.equal(opened, false);
    target.resolve({ accessible: true });
    assert.deepEqual(await result, { accessible: true });
    assert.equal(lifecycle.canPresent, false);
    baseline.resolve();
    assert.equal(await lifecycle.reconcile(), true);
    assert.equal(lifecycle.canPresent, true);
    lifecycle.dispose();
  });
}
test('denied target stays denied even when baseline succeeds', async () => {
  const lifecycle = new NotificationPresentationLifecycle(true);
  assert.deepEqual(await synchronizePushTarget(lifecycle, async () => ({ accessible: false })), { accessible: false });
  lifecycle.dispose();
});
test('target failure propagates without waiting for an unrelated baseline', async () => {
  const lifecycle = new NotificationPresentationLifecycle(true);
  lifecycle.register('slow', () => new Promise(() => {}));
  await assert.rejects(synchronizePushTarget(lifecycle, async () => { throw new Error('offline'); }), /offline/);
  assert.equal(lifecycle.canPresent, false);
  lifecycle.dispose();
});
