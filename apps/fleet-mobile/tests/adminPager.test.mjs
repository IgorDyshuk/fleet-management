import assert from 'node:assert/strict';
import test from 'node:test';

import {
  clampAdminPagerIndex,
  getAdminPeoplePageDepth,
  getAdminPagerIndexFromOffset,
  getAdminPagerOffset,
  getAdminPagerProgress,
} from '../src/features/admin/adminPagerModel.ts';

const tabCount = 4;
const pageWidth = 390;

test('admin pager clamps every index to its four available pages', () => {
  assert.equal(clampAdminPagerIndex(-1, tabCount), 0);
  assert.equal(clampAdminPagerIndex(0, tabCount), 0);
  assert.equal(clampAdminPagerIndex(1, tabCount), 1);
  assert.equal(clampAdminPagerIndex(2, tabCount), 2);
  assert.equal(clampAdminPagerIndex(3, tabCount), 3);
  assert.equal(clampAdminPagerIndex(4, tabCount), 3);
});

test('admin pager target offsets always snap to an exact page boundary', () => {
  assert.deepEqual(
    [0, 1, 2, 3].map((index) => getAdminPagerOffset(index, pageWidth, tabCount)),
    [0, 390, 780, 1170],
  );
  assert.equal(getAdminPagerOffset(-4, pageWidth, tabCount), 0);
  assert.equal(getAdminPagerOffset(8, pageWidth, tabCount), 1170);
});

test('admin pager resolves completed and cancelled native paging to whole pages', () => {
  assert.equal(getAdminPagerIndexFromOffset(0, pageWidth, tabCount), 0);
  assert.equal(getAdminPagerIndexFromOffset(389, pageWidth, tabCount), 1);
  assert.equal(getAdminPagerIndexFromOffset(780, pageWidth, tabCount), 2);
  assert.equal(getAdminPagerIndexFromOffset(1170, pageWidth, tabCount), 3);
  assert.equal(getAdminPagerIndexFromOffset(110, pageWidth, tabCount), 0);
  assert.equal(getAdminPagerIndexFromOffset(-50, pageWidth, tabCount), 0);
  assert.equal(getAdminPagerIndexFromOffset(10000, pageWidth, tabCount), 3);
});

test('admin pager progress follows native scroll but cannot leave valid indicator bounds', () => {
  assert.equal(getAdminPagerProgress(-20, pageWidth, tabCount), 0);
  assert.equal(getAdminPagerProgress(195, pageWidth, tabCount), 0.5);
  assert.equal(getAdminPagerProgress(975, pageWidth, tabCount), 2.5);
  assert.equal(getAdminPagerProgress(2000, pageWidth, tabCount), 3);
  assert.equal(getAdminPagerProgress(100, 0, tabCount), 0);
});

test('admin people pager gives touch ownership to exactly one nested page', () => {
  assert.equal(
    getAdminPeoplePageDepth({
      isCreateOpen: false,
      isDetailOpen: false,
      isEditOpen: false,
    }),
    0,
  );
  assert.equal(
    getAdminPeoplePageDepth({
      isCreateOpen: false,
      isDetailOpen: true,
      isEditOpen: false,
    }),
    1,
  );
  assert.equal(
    getAdminPeoplePageDepth({
      isCreateOpen: true,
      isDetailOpen: false,
      isEditOpen: false,
    }),
    1,
  );
  assert.equal(
    getAdminPeoplePageDepth({
      isCreateOpen: true,
      isDetailOpen: true,
      isEditOpen: true,
    }),
    2,
  );
});
