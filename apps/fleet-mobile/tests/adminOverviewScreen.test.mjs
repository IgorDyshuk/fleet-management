import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(testDirectory, '../../..');
const readRepositoryFile = (path) => readFile(join(repositoryRoot, path), 'utf8');

test('admin overview is service-driven and supports loading, retry and pull-to-refresh', async () => {
  const [screen, hook, composition] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/useAdminOverview.ts'),
    readRepositoryFile('apps/fleet-mobile/src/services/composition/createAppServices.ts'),
  ]);

  assert.ok(screen.includes('useAdminOverview(adminOverviewService)'));
  assert.ok(screen.includes('<RefreshControl'));
  assert.ok(screen.includes("refreshing={overviewStatus === 'refreshing'}"));
  assert.ok(screen.includes('Завантажуємо стан системи…'));
  assert.ok(screen.includes('Не вдалося завантажити огляд'));
  assert.ok(screen.includes('Подій, що потребують уваги, немає.'));
  assert.ok(hook.includes('service.getOverview()'));
  assert.ok(hook.includes("load('refreshing')"));
  assert.ok(
    composition.includes(
      'adminOverviewService: new HttpAdminOverviewService(authenticatedApiTransport)',
    ),
  );
  assert.ok(composition.includes('adminOverviewService: mockAdminOverviewService'));
});
