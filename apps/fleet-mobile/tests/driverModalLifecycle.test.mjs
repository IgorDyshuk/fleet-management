import assert from 'node:assert/strict';
import test from 'node:test';

import {
  canStartModalSwipe,
  resolveModalCloseCompletion,
  resolveModalVisibilityTransition,
  shouldDismissModalSwipe,
} from '../src/features/driver/components/driverModalLifecycle.ts';

const completion = (overrides = {}) =>
  resolveModalCloseCompletion({
    activeCloseToken: 3,
    closeToken: 3,
    currentVisibilityRevision: 1,
    notifyParent: false,
    visible: false,
    visibilityRevisionAtStart: 1,
    ...overrides,
  });

test('prop-driven modal close completes when it remains hidden', () => {
  assert.equal(completion(), 'complete');
});

test('a fallback completion can release a hidden modal when the native animation callback is missed', () => {
  // The JavaScript fallback intentionally uses the same guarded completion
  // path as Reanimated. It may release only the close operation it started.
  assert.equal(
    completion({
      activeCloseToken: 8,
      closeToken: 8,
      currentVisibilityRevision: 4,
      visibilityRevisionAtStart: 4,
      visible: false,
    }),
    'complete',
  );
});

test('prop-driven modal close resumes when the modal reopens mid-animation', () => {
  assert.equal(
    completion({
      visible: true,
    }),
    'resume',
  );
});

test('a reopen on the close callback boundary resumes the modal', () => {
  assert.equal(
    completion({
      currentVisibilityRevision: 2,
      notifyParent: false,
      visible: true,
    }),
    'resume',
  );
});

test('a user-requested close still completes while parent visibility is true', () => {
  assert.equal(
    completion({
      notifyParent: true,
      visible: true,
    }),
    'complete',
  );
});

test('a user-requested close is cancelled after a visibility cycle', () => {
  assert.equal(
    completion({
      currentVisibilityRevision: 3,
      notifyParent: true,
      visible: true,
    }),
    'resume',
  );
});

test('stale animation callbacks cannot hide or reopen the current modal', () => {
  assert.equal(completion({ closeToken: 2 }), 'ignore');
  assert.equal(completion({ activeCloseToken: 4 }), 'ignore');
});

test('a swipe can start only for a dismissible modal that is not closing', () => {
  assert.equal(canStartModalSwipe(true, false), true);
  assert.equal(canStartModalSwipe(false, false), false);
  assert.equal(canStartModalSwipe(true, true), false);
  assert.equal(canStartModalSwipe(false, true), false);
});

const visibilityTransition = (overrides = {}) =>
  resolveModalVisibilityTransition({
    isClosing: false,
    previousVisible: true,
    retainPresentation: true,
    visible: false,
    ...overrides,
  });

test('only a real visibility transition starts close or resume motion', () => {
  assert.equal(visibilityTransition(), 'close');
  assert.equal(
    visibilityTransition({
      isClosing: true,
      previousVisible: false,
      visible: true,
    }),
    'resume',
  );
});

test('a parent rerender cannot cancel a user-requested close', () => {
  assert.equal(
    visibilityTransition({
      isClosing: true,
      previousVisible: true,
      visible: true,
    }),
    'none',
  );
});

test('visibility changes do not start duplicate close or open animations', () => {
  assert.equal(visibilityTransition({ isClosing: true }), 'none');
  assert.equal(
    visibilityTransition({
      previousVisible: false,
      retainPresentation: false,
      visible: true,
    }),
    'none',
  );
  assert.equal(visibilityTransition({ retainPresentation: false }), 'none');
});

test('a swipe restores its position if dismissal becomes unavailable', () => {
  const swipe = (overrides = {}) =>
    shouldDismissModalSwipe({
      canDismiss: true,
      distance: 0,
      minimumDistance: 96,
      minimumVelocity: 900,
      velocity: 0,
      ...overrides,
    });

  assert.equal(swipe({ distance: 96 }), true);
  assert.equal(swipe({ velocity: 900 }), true);
  assert.equal(swipe({ distance: 95, velocity: 899 }), false);
  assert.equal(swipe({ canDismiss: false, distance: 200 }), false);
  assert.equal(swipe({ canDismiss: false, velocity: 2_000 }), false);
});
