import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(testDirectory, '../../..');
const readRepositoryFile = (path) => readFile(join(repositoryRoot, path), 'utf8');

test('admin orders workspace is read-only and opens dedicated detail routes', async () => {
  const [adminScreen, list, detail, history, layout, detailRoute, historyRoute] =
    await Promise.all([
      readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminScreen.tsx'),
      readRepositoryFile('apps/fleet-mobile/src/features/dispatcher/DispatcherScreen.tsx'),
      readRepositoryFile('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderDetailScreen.tsx'),
      readRepositoryFile('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderHistoryScreen.tsx'),
      readRepositoryFile('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
      readRepositoryFile('apps/fleet-mobile/src/app/(app)/admin/orders/[orderId].tsx'),
      readRepositoryFile('apps/fleet-mobile/src/app/(app)/admin/orders/[orderId]/history.tsx'),
    ]);

  assert.ok(adminScreen.includes('<DispatcherOrdersList'));
  assert.ok(adminScreen.includes('contentHorizontalPadding={16}'));
  assert.ok(adminScreen.includes('onOpenSettings={openSettings}'));
  assert.ok(adminScreen.includes("router.push(`/(app)/admin/orders/${orderId}`)"));
  assert.ok(adminScreen.includes("ios: 'list.bullet.rectangle'"));
  assert.ok(adminScreen.includes("android: 'assignment'"));
  assert.ok(adminScreen.includes("web: 'assignment'"));
  assert.ok(list.includes('export function DispatcherOrdersList'));
  assert.ok(list.includes('contentHorizontalPadding = 14'));
  assert.ok(list.includes('{ paddingHorizontal: contentHorizontalPadding }'));
  assert.ok(list.includes('accessibilityLabel="Відкрити налаштування"'));
  assert.ok(list.includes('name={{ ios: "gearshape", android: "settings", web: "settings" }}'));
  assert.ok(list.includes('const canCreateOrder = Boolean(onCreateOrder)'));
  assert.ok(list.includes('if (!onPress)'));
  assert.ok(detail.includes('export function AdminOrderDetailScreen()'));
  assert.ok(detail.includes('mode === "dispatcher" ? ('));
  assert.ok(detail.includes('router.push(`/(app)/admin/orders/${id}/history`)'));
  assert.ok(history.includes('export function AdminOrderHistoryScreen()'));
  assert.ok(detailRoute.includes('AdminOrderDetailScreen'));
  assert.ok(historyRoute.includes('AdminOrderHistoryScreen'));
  assert.ok(layout.includes('name="admin/orders/[orderId]"'));
  assert.ok(layout.includes('name="admin/orders/[orderId]/history"'));
});
