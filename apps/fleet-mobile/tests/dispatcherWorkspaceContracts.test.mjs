import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(testDirectory, '../../..');
const read = (path) => readFile(join(repositoryRoot, path), 'utf8');

test('dispatcher route and screen use the orders service boundary', async () => {
  const [routes, layout, screen, services] = await Promise.all([
    read('apps/fleet-mobile/src/navigation/authRoutes.ts'),
    read('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherScreen.tsx'),
    read('apps/fleet-mobile/src/services/composition/createAppServices.ts'),
  ]);

  assert.ok(routes.includes("dispatcher: '/(app)/dispatcher'"));
  assert.ok(layout.includes('<Stack.Screen name="dispatcher" />'));
  assert.ok(screen.includes('useDispatcherOrders(ordersService)'));
  assert.ok(screen.includes('MobileWorkspaceTabBar'));
  assert.ok(screen.includes('label: "Замовлення"'));
  assert.ok(screen.includes('label: "Акаунт"'));
  assert.ok(services.includes('ordersService: new UnsupportedOrdersService()'));
});

test('dispatcher list source does not use legacy XL, financial fields or unconfirmed operations', async () => {
  const [screen, presentation, fixtures] = await Promise.all([
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherScreen.tsx'),
    read('apps/fleet-mobile/src/features/dispatcher/orderPresentation.ts'),
    read('apps/fleet-mobile/src/services/orders/mockOrderFixtures.ts'),
  ]);

  for (const source of [screen, presentation, fixtures]) {
    assert.equal(source.includes('xl'), false);
    assert.equal(source.includes('XL'), false);
    assert.equal(source.includes('clientPrice'), false);
    assert.equal(source.includes('executorPayments'), false);
    assert.equal(source.includes('companyRemainder'), false);
  }

  assert.ok(presentation.includes('Забір у морг'));
  assert.ok(presentation.includes('Винос з дому'));
  assert.ok(presentation.includes('Процесія на кладовище'));
  assert.ok(presentation.includes('Транзит на кремацію'));
});
