import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

const read = (relativePath) =>
  readFile(new URL(relativePath, root), 'utf8');

test('iOS worklet transitions do not schedule completion callbacks back onto JS', async () => {
  const [admin, dispatcher, driverModal] = await Promise.all([
    read('src/features/admin/AdminScreen.tsx'),
    read('src/features/dispatcher/DispatcherScreen.tsx'),
    read('src/features/driver/components/DriverModal.tsx'),
  ]);

  assert.doesNotMatch(admin, /runOnJS/);
  assert.doesNotMatch(dispatcher, /runOnJS/);
  assert.doesNotMatch(driverModal, /scheduleOnRN/);
  assert.match(admin, /pagerTransitionTimerRef\.current = setTimeout/);
  assert.match(dispatcher, /pagerTransitionTimerRef\.current = setTimeout/);
  assert.match(driverModal, /closeFallbackTimerRef\.current = setTimeout/);
});
