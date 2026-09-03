import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getUserActivityPreview,
  getUserHistoryTitle,
  USER_HISTORY_PREVIEW_LIMIT,
} from '../src/features/admin/userHistoryPresentation.ts';

test('user history preview keeps exactly ten newest items', () => {
  const activity = Array.from({ length: 12 }, (_, index) => ({
    id: `event-${index + 1}`,
  }));

  const preview = getUserActivityPreview(activity);

  assert.equal(USER_HISTORY_PREVIEW_LIMIT, 10);
  assert.equal(preview.length, 10);
  assert.deepEqual(
    preview.map((item) => item.id),
    [
      'event-1', 'event-2', 'event-3', 'event-4', 'event-5',
      'event-6', 'event-7', 'event-8', 'event-9', 'event-10',
    ],
  );
});

test('user history title is role-specific for every worker role', () => {
  assert.equal(getUserHistoryTitle('driver'), 'Історія водія');
  assert.equal(getUserHistoryTitle('logist'), 'Історія логіста');
  assert.equal(getUserHistoryTitle('dispatcher'), 'Історія диспетчера');
});
