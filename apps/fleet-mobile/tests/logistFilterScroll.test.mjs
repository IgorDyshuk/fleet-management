import assert from 'node:assert/strict';
import test from 'node:test';
import { getWorkFilterScrollOffset } from '../src/features/logist/logistFilterScroll.ts';

test('work filters align with the same inset as the queue', () => {
  assert.equal(getWorkFilterScrollOffset(180, 320, 650, 0), 168);
});

test('cancelled filter stops at the content edge instead of overshooting', () => {
  assert.equal(getWorkFilterScrollOffset(510, 320, 650, 0), 330);
  assert.equal(getWorkFilterScrollOffset(510, 320, 650, 330), null);
});

test('returning to all stops at zero', () => {
  assert.equal(getWorkFilterScrollOffset(1, 320, 650, 330), 0);
});

test('wide screens do not scroll a fully fitting strip', () => {
  assert.equal(getWorkFilterScrollOffset(510, 800, 650, 0), null);
});

test('unmeasured strips do not start an animation', () => {
  assert.equal(getWorkFilterScrollOffset(510, 0, 650, 0), null);
  assert.equal(getWorkFilterScrollOffset(510, 320, 0, 0), null);
});

test('subpixel layout differences do not retrigger an animation', () => {
  assert.equal(getWorkFilterScrollOffset(510, 320, 650, 329.5), null);
});
