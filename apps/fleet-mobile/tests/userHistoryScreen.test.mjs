import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('user detail limits activity preview and shows a full-history action only when needed', async () => {
  const detail = await read('src/features/admin/AdminUserDetailScreen.tsx');

  assert.ok(detail.includes('USER_HISTORY_PREVIEW_LIMIT'));
  assert.ok(detail.includes('getUserActivityPreview(user.activity)'));
  assert.ok(detail.includes('user.activity.length > USER_HISTORY_PREVIEW_LIMIT'));
  assert.ok(detail.includes('Вся історія'));
  assert.ok(detail.includes('onOpenUserHistory(user.id)'));
  assert.equal(detail.includes('count={user.activity.length}'), false);
});

test('admin and logist get role-safe user history routes', async () => {
  const [routes, layout, adminRoute, logistRoute] = await Promise.all([
    read('src/features/admin/AdminRouteScreens.tsx'),
    read('src/app/(app)/_layout.tsx'),
    read('src/app/(app)/admin/people/[userId]/history.tsx'),
    read('src/app/(app)/logist/resources/drivers/[userId]/history.tsx'),
  ]);

  assert.ok(routes.includes('AdminUserHistoryRouteScreen'));
  assert.ok(routes.includes('LogistDriverHistoryRouteScreen'));
  assert.ok(routes.includes('`/(app)/admin/people/${nextUserId}/history`'));
  assert.ok(routes.includes('`/(app)/logist/resources/drivers/${nextUserId}/history`'));
  assert.ok(layout.includes('admin/people/[userId]/history'));
  assert.ok(layout.includes('logist/resources/drivers/[userId]/history'));
  assert.ok(adminRoute.includes('AdminUserHistoryRouteScreen'));
  assert.ok(logistRoute.includes('LogistDriverHistoryRouteScreen'));
});

test('full user history reuses preview cards and supports states and refresh', async () => {
  const [screen, card] = await Promise.all([
    read('src/features/admin/UserHistoryScreen.tsx'),
    read('src/features/admin/UserActivityCard.tsx'),
  ]);

  assert.ok(screen.includes('FlatList'));
  assert.ok(screen.includes('RefreshControl'));
  assert.ok(screen.includes("status === 'loading'"));
  assert.ok(screen.includes("status === 'error'"));
  assert.ok(screen.includes("status === 'not_found'"));
  assert.ok(screen.includes('onRefresh={() => void refresh()}'));
  assert.ok(screen.includes('<UserActivityCard activity={item} />'));
  assert.ok(card.includes('activityRow'));
  assert.ok(card.includes('Історії користувача ще немає'));
});

test('user history shares the card snapshot within the authenticated session', async () => {
  const [screen, detail, provider, hook, layout] = await Promise.all([
    read('src/features/admin/UserHistoryScreen.tsx'),
    read('src/features/admin/useAdminUserDetail.ts'),
    read('src/state/UserHistoryProvider.tsx'),
    read('src/features/admin/useUserHistory.ts'),
    read('src/app/_layout.tsx'),
  ]);
  assert.ok(screen.includes('useUserHistory(userId, service)'));
  assert.ok(!screen.includes('useAdminUserDetail'));
  assert.ok(detail.includes('historyStore.seed('));
  assert.ok(detail.includes('historyStore.subscribe('));
  assert.ok(provider.includes('key={JSON.stringify([currentUser?.id, currentUser?.role])}'));
  assert.ok(provider.includes('new WeakMap<AdminUsersService, UserHistoryStore>'));
  assert.ok(provider.includes('batch.resync'));
  assert.ok(provider.includes('invalidate(item.id, true)'));
  assert.ok(hook.includes("realtime?.getStatus() !== 'connected'"));
  assert.ok(layout.includes('<UserHistoryProvider>'));
});
