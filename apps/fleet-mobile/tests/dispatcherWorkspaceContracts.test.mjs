import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(testDirectory, '../../..');
const read = (path) => readFile(join(repositoryRoot, path), 'utf8');

test('dispatcher route and screen use the orders service boundary', async () => {
  const [routes, layout, screen, services, ordersHook] = await Promise.all([
    read('apps/fleet-mobile/src/navigation/authRoutes.ts'),
    read('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherScreen.tsx'),
    read('apps/fleet-mobile/src/services/composition/createAppServices.ts'),
    read('apps/fleet-mobile/src/features/dispatcher/useDispatcherOrders.ts'),
  ]);

  assert.ok(routes.includes("dispatcher: '/(app)/dispatcher'"));
  assert.ok(layout.includes('<Stack.Screen name="dispatcher" />'));
  assert.ok(screen.includes('useDispatcherOrders(ordersService)'));
  assert.ok(screen.includes('useFocusEffect'));
  assert.ok(screen.includes('ordersState.reloadSilently'));
  assert.ok(ordersHook.includes('reloadSilently'));
  assert.ok(ordersHook.includes('useOrders'));
  assert.ok(screen.includes('MobileWorkspaceTabBar'));
  assert.ok(screen.includes('label: "Замовлення"'));
  assert.ok(screen.includes('label: "Акаунт"'));
  assert.ok(services.includes('ordersService: new HttpOrdersService(authenticatedApiTransport)'));
});

test('dispatcher account tab shows dispatcher data and confirms sign out', async () => {
  const screen = await read('apps/fleet-mobile/src/features/dispatcher/DispatcherScreen.tsx');

  assert.equal(screen.includes('AccountPlaceholder'), false);
  assert.ok(screen.includes('<DispatcherAccountPage'));
  assert.ok(screen.includes('useAuth()'));
  assert.ok(screen.includes('getAuthUserDisplayName(user)'));
  assert.ok(screen.includes('Особиста інформація диспетчера'));
  assert.ok(screen.includes('Контактні дані'));
  assert.ok(screen.includes('Вийти з акаунта'));
  assert.ok(screen.includes('<ConfirmModal'));
  assert.ok(screen.includes('title="Вийти з акаунта?"'));
  assert.ok(screen.includes('signOut({ activeShiftHandling: "none" })'));
});

test('dispatcher order detail opens a dedicated edit route with version-safe service boundary', async () => {
  const [layout, detail, edit, orders] = await Promise.all([
    read('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderDetailScreen.tsx'),
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderEditScreen.tsx'),
    read('apps/fleet-mobile/src/services/orders/ordersModel.ts'),
  ]);

  assert.ok(layout.includes('dispatcher/orders/[orderId]/edit'));
  assert.ok(detail.includes('Редагувати замовлення'));
  assert.ok(detail.includes('orders/${id}/edit'));
  assert.ok(detail.includes('useFocusEffect'));
  assert.ok(detail.includes('label="Час виконання"'));
  assert.ok(detail.includes('formatExecutionInterval(order.scheduledAt, order.scheduledEndAt)'));
  assert.ok(detail.includes('accessibilityLabel={`Час виконання:'));
  assert.equal(detail.includes('label="Час подачі"'), false);
  assert.equal(detail.includes('MobileWorkspaceTabBar'), false);
  assert.equal(detail.includes('label: "Акаунт"'), false);
  assert.ok(edit.includes('Умови замовлення зміняться'));
  assert.equal(edit.includes('Причина коригування'), false);
  assert.match(
    edit,
    /const updatedOrder = await updateOrder\(order!\.id, input\);[\s\S]*?leaveScreen\(\(\) => router\.back\(\)\);/,
  );
  assert.ok(orders.includes('expectedVersion'));
  assert.ok(orders.includes('updateOrder'));
});

test('dispatcher order history has one nested route and both detail actions use its stable order id', async () => {
  const [layout, detail, historyRoute, historyScreen, orders] = await Promise.all([
    read('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderDetailScreen.tsx'),
    read('apps/fleet-mobile/src/app/(app)/dispatcher/orders/[orderId]/history.tsx'),
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderHistoryScreen.tsx'),
    read('apps/fleet-mobile/src/services/orders/ordersModel.ts'),
  ]);

  assert.ok(layout.includes('dispatcher/orders/[orderId]/history'));
  assert.ok(historyRoute.includes('DispatcherOrderHistoryScreen'));
  assert.ok(detail.includes('router.push(`/(app)/dispatcher/orders/${id}/history`)'));
  assert.equal(detail.includes('Історія змін замовлення буде реалізована наступним етапом.'), false);
  assert.ok(historyScreen.includes('getOrder(id)'));
  assert.ok(historyScreen.includes('ordersService.listOrderHistory(id)'));
  assert.ok(historyScreen.includes('accessibilityLabel="Назад"'));
  assert.ok(historyScreen.includes('Усі зміни зберігаються в системі'));
  assert.ok(detail.includes('accessibilityLabel="Відкрити історію змін"'));
  assert.equal(detail.includes('historyEnabled'), false);
  assert.equal(detail.includes('style={styles.historyCard}'), false);
  assert.equal(historyScreen.includes('Фільтри'), false);
  assert.equal(historyScreen.includes('mockOrderFixtures'), false);
  assert.equal(historyScreen.includes('executorPayments'), false);
  assert.equal(historyScreen.includes('driverPayment'), false);
  assert.equal(historyScreen.includes('companyRemainder'), false);
  assert.ok(orders.includes('versionBefore'));
  assert.ok(orders.includes('versionAfter'));
  assert.ok(orders.includes('statusAtChange'));
  assert.ok(detail.includes('kind?: string'));
  assert.ok(historyScreen.includes('kind?: string'));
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
