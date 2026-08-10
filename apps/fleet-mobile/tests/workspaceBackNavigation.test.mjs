import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getDispatcherOrderEditFallbackHref,
  getLogistOrderReturnTarget,
  getLogistWizardFallbackHref,
  getOrderDetailHref,
  getOrderHistoryBackHref,
  getWorkspaceRootHref,
} from '../src/features/workspaceBackNavigation.ts';

test('successful logist assignment details carry the default queue return target', () => {
  assert.equal(
    getOrderDetailHref('logist', 'order-1', 'queue'),
    '/(app)/logist/orders/order-1?returnTo=queue',
  );
  assert.equal(getWorkspaceRootHref('logist', 'queue'), '/(app)/logist');
  assert.equal(getWorkspaceRootHref('logist', 'work'), '/(app)/logist?tab=work');
  assert.equal(getLogistOrderReturnTarget('queue'), 'queue');
  assert.equal(getLogistOrderReturnTarget(['queue', 'work']), 'queue');
  assert.equal(getLogistOrderReturnTarget('vehicles'), null);
});

test('direct order routes fall back to their logical parent instead of an empty stack', () => {
  assert.equal(getWorkspaceRootHref('dispatcher'), '/(app)/dispatcher');
  assert.equal(getWorkspaceRootHref('admin'), '/(app)/admin');
  assert.equal(getOrderHistoryBackHref('logist', 'order-1'), '/(app)/logist/orders/order-1');
  assert.equal(getDispatcherOrderEditFallbackHref('order-1'), '/(app)/dispatcher/orders/order-1');
  assert.equal(getDispatcherOrderEditFallbackHref(), '/(app)/dispatcher');
  assert.equal(getLogistWizardFallbackHref('conditions', 'order-1'), '/(app)/logist/orders/order-1');
  assert.equal(getLogistWizardFallbackHref('vehicles', 'order-1'), '/(app)/logist/orders/order-1/conditions');
  assert.equal(getLogistWizardFallbackHref('confirmation', 'order-1'), '/(app)/logist/orders/order-1/vehicles');
});
