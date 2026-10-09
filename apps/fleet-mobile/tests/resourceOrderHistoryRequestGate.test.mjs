import assert from 'node:assert/strict';
import test from 'node:test';

import { ResourceOrderHistoryRequestGate } from '../src/features/admin/resourceOrderHistoryRequestGate.ts';

const deferred = () => {
  let reject;
  let resolve;
  const promise = new Promise((nextResolve, nextReject) => {
    reject = nextReject;
    resolve = nextResolve;
  });
  return { promise, reject, resolve };
};

const runControlledRequest = async ({
  apply,
  fail = () => undefined,
  gate,
  response,
  token,
}) => {
  try {
    const value = await response.promise;
    if (gate.isCurrent(token)) apply(value);
  } catch (error) {
    if (gate.isCurrent(token)) fail(error);
  } finally {
    gate.finish(token);
  }
};

test('resource B stays current when the older resource A response arrives last', async () => {
  const gate = new ResourceOrderHistoryRequestGate();
  const responseA = deferred();
  const responseB = deferred();
  const applied = [];
  const requestA = runControlledRequest({
    apply: (value) => applied.push(value),
    gate,
    response: responseA,
    token: gate.beginFirstPage(),
  });

  gate.invalidate();
  const requestB = runControlledRequest({
    apply: (value) => applied.push(value),
    gate,
    response: responseB,
    token: gate.beginFirstPage(),
  });
  responseB.resolve('resource-B');
  await requestB;
  responseA.resolve('resource-A');
  await requestA;

  assert.deepEqual(applied, ['resource-B']);
});

test('the latest first-page request wins across refresh and polling order', async () => {
  const gate = new ResourceOrderHistoryRequestGate();
  const pollingResponse = deferred();
  const refreshResponse = deferred();
  const applied = [];
  const polling = runControlledRequest({
    apply: (value) => applied.push(value),
    gate,
    response: pollingResponse,
    token: gate.beginFirstPage(),
  });
  const refresh = runControlledRequest({
    apply: (value) => applied.push(value),
    gate,
    response: refreshResponse,
    token: gate.beginFirstPage(),
  });

  refreshResponse.resolve('manual-refresh');
  await refresh;
  pollingResponse.resolve('older-poll');
  await polling;

  assert.deepEqual(applied, ['manual-refresh']);
});

test('refresh owns the gate over load-more and an old finally cannot release a newer request', async () => {
  const gate = new ResourceOrderHistoryRequestGate();
  const oldLoadMoreResponse = deferred();
  const oldLoadMoreToken = gate.beginLoadMore();
  assert.ok(oldLoadMoreToken);
  const oldLoadMore = runControlledRequest({
    apply: () => undefined,
    gate,
    response: oldLoadMoreResponse,
    token: oldLoadMoreToken,
  });

  const refreshToken = gate.beginFirstPage();
  assert.equal(gate.beginLoadMore(), null);
  assert.equal(gate.finish(refreshToken), true);

  const newLoadMoreResponse = deferred();
  const newLoadMoreToken = gate.beginLoadMore();
  assert.ok(newLoadMoreToken);
  oldLoadMoreResponse.resolve('stale-page');
  await oldLoadMore;

  assert.equal(gate.beginLoadMore(), null);
  newLoadMoreResponse.resolve('current-page');
  await runControlledRequest({
    apply: () => undefined,
    gate,
    response: newLoadMoreResponse,
    token: newLoadMoreToken,
  });
  assert.ok(gate.beginLoadMore());
});

test('cleanup suppresses both a late success and a late failure', async () => {
  const gate = new ResourceOrderHistoryRequestGate();
  const successResponse = deferred();
  const failureResponse = deferred();
  const applied = [];
  const failures = [];
  const successRequest = runControlledRequest({
    apply: (value) => applied.push(value),
    gate,
    response: successResponse,
    token: gate.beginFirstPage(),
  });
  const failureToken = gate.beginFirstPage();
  const failureRequest = runControlledRequest({
    apply: (value) => applied.push(value),
    fail: (error) => failures.push(error),
    gate,
    response: failureResponse,
    token: failureToken,
  });

  gate.invalidate();
  successResponse.resolve('late-success');
  failureResponse.reject(new Error('late-failure'));
  await Promise.all([successRequest, failureRequest]);

  assert.deepEqual(applied, []);
  assert.deepEqual(failures, []);
});
