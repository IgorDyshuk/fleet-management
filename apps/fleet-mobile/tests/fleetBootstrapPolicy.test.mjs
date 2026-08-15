import assert from 'node:assert/strict';
import test from 'node:test';

import { canBootstrapFleetWorkspace } from '../src/state/fleetBootstrapPolicy.ts';

test('HTTP driver bootstrap does not run in a logist session', () => {
  assert.equal(canBootstrapFleetWorkspace('logist', ['driver']), false);
  assert.equal(canBootstrapFleetWorkspace('driver', ['driver']), true);
});

test('mock runtime preserves the existing driver and logist fleet bootstrap', () => {
  assert.equal(canBootstrapFleetWorkspace('driver'), true);
  assert.equal(canBootstrapFleetWorkspace('logist'), true);
  assert.equal(canBootstrapFleetWorkspace(null), false);
});
