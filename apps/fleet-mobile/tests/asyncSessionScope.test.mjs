import assert from 'node:assert/strict';
import test from 'node:test';

import { AsyncSessionScope } from '../src/state/AsyncSessionScope.ts';

const deferred = () => {
  let resolve;
  const promise = new Promise((nextResolve) => {
    resolve = nextResolve;
  });
  return { promise, resolve };
};

test('a response from a closed session is rejected after it arrives', async () => {
  const response = deferred();
  const scope = new AsyncSessionScope();
  scope.activate();
  const request = scope.run(() => response.promise);
  const rejection = assert.rejects(request, /Session is no longer active/);
  scope.deactivate();
  response.resolve('old driver snapshot');
  await rejection;
});

test('a closed session cannot start a follow-up request', async () => {
  let calls = 0;
  const scope = new AsyncSessionScope();
  scope.activate();
  scope.deactivate();
  await assert.rejects(
    scope.run(async () => {
      calls += 1;
      return 'unexpected';
    }),
    /Session is no longer active/,
  );
  assert.equal(calls, 0);
});

test('reactivation cannot make an earlier request valid again', async () => {
  const response = deferred();
  const scope = new AsyncSessionScope();
  scope.activate();
  const oldRequest = scope.run(() => response.promise);
  const rejection = assert.rejects(oldRequest, /Session is no longer active/);
  scope.deactivate();
  scope.activate();
  response.resolve('old driver snapshot');
  await rejection;
  assert.equal(await scope.run(async () => 'new driver snapshot'), 'new driver snapshot');
});
