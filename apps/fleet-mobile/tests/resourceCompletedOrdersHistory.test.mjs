import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  getCompletedOrdersPreview,
  RESOURCE_COMPLETED_ORDERS_PREVIEW_LIMIT,
} from '../src/features/admin/resourceOrderHistoryPresentation.ts';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('completed-order preview contains only three newest rows', () => {
  const items = Array.from({ length: 5 }, (_, index) => ({
    id: `order-${index + 1}`,
  }));
  const preview = getCompletedOrdersPreview(items);

  assert.equal(RESOURCE_COMPLETED_ORDERS_PREVIEW_LIMIT, 3);
  assert.deepEqual(
    preview.map((item) => item.id),
    ['order-1', 'order-2', 'order-3'],
  );
});

test('vehicle and driver details use a three-row preview and full-history action', async () => {
  const [userDetail, vehicleDetail] = await Promise.all([
    read('src/features/admin/AdminUserDetailScreen.tsx'),
    read('src/features/admin/AdminVehicleDetailScreen.tsx'),
  ]);

  for (const detail of [userDetail, vehicleDetail]) {
    assert.ok(detail.includes('RESOURCE_COMPLETED_ORDERS_PREVIEW_LIMIT'));
    assert.ok(detail.includes('pageSize: RESOURCE_COMPLETED_ORDERS_PREVIEW_LIMIT'));
    assert.ok(detail.includes('getCompletedOrdersPreview(completedOrders.items)'));
    assert.ok(detail.includes('completedOrders.hasMore'));
    assert.ok(detail.includes('Вся історія'));
  }
  assert.ok(userDetail.includes('onOpenCompletedOrdersHistory(user.id)'));
  assert.ok(vehicleDetail.includes('onOpenCompletedOrdersHistory(vehicle.id)'));
});

test('completed-order history routes are role-safe and full screen reuses the existing card', async () => {
  const [routes, layout, screen, card, adminUser, adminVehicle, logistUser, logistVehicle] = await Promise.all([
    read('src/features/admin/AdminRouteScreens.tsx'),
    read('src/app/(app)/_layout.tsx'),
    read('src/features/admin/ResourceCompletedOrdersHistoryScreen.tsx'),
    read('src/features/admin/ResourceCompletedOrdersCard.tsx'),
    read('src/app/(app)/admin/people/[userId]/completed-orders.tsx'),
    read('src/app/(app)/admin/vehicles/[vehicleId]/completed-orders.tsx'),
    read('src/app/(app)/logist/resources/drivers/[userId]/completed-orders.tsx'),
    read('src/app/(app)/logist/resources/[vehicleId]/completed-orders.tsx'),
  ]);

  assert.ok(routes.includes('AdminUserCompletedOrdersHistoryRouteScreen'));
  assert.ok(routes.includes('AdminVehicleCompletedOrdersHistoryRouteScreen'));
  assert.ok(routes.includes('LogistDriverCompletedOrdersHistoryRouteScreen'));
  assert.ok(routes.includes('LogistVehicleCompletedOrdersHistoryRouteScreen'));
  assert.ok(routes.includes('`/(app)/admin/people/${nextUserId}/completed-orders`'));
  assert.ok(routes.includes('`/(app)/admin/vehicles/${nextVehicleId}/completed-orders`'));
  assert.ok(routes.includes('`/(app)/logist/resources/drivers/${nextUserId}/completed-orders`'));
  assert.ok(routes.includes('`/(app)/logist/resources/${nextVehicleId}/completed-orders`'));
  assert.ok(layout.includes('admin/people/[userId]/completed-orders'));
  assert.ok(layout.includes('admin/vehicles/[vehicleId]/completed-orders'));
  assert.ok(layout.includes('logist/resources/drivers/[userId]/completed-orders'));
  assert.ok(layout.includes('logist/resources/[vehicleId]/completed-orders'));
  assert.ok(screen.includes('FlatList'));
  assert.ok(screen.includes('RefreshControl'));
  assert.ok(screen.includes('pageSize: RESOURCE_COMPLETED_ORDERS_PAGE_SIZE'));
  assert.ok(screen.includes('history.loadMore()'));
  assert.ok(screen.includes('Завантажити ще'));
  assert.ok(screen.includes('<ResourceCompletedOrdersCard'));
  assert.ok(screen.includes('onOpenOrder={onOpenOrder}'));
  assert.ok(screen.includes('onRefresh={() => void history.refresh()}'));
  assert.ok(card.includes('orderNumber'));
  assert.ok(card.includes('accessibilityLabel={`Відкрити замовлення ${item.orderNumber}`}'));
  assert.ok(card.includes("name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}"));
  assert.ok(card.includes('onPress={() => onOpenOrder(item.id)}'));
  assert.ok(routes.includes('`/(app)/admin/orders/${orderId}`'));
  assert.ok(routes.includes('`/(app)/logist/orders/${orderId}`'));
  assert.ok(adminUser.includes('AdminUserCompletedOrdersHistoryRouteScreen'));
  assert.ok(adminVehicle.includes('AdminVehicleCompletedOrdersHistoryRouteScreen'));
  assert.ok(logistUser.includes('LogistDriverCompletedOrdersHistoryRouteScreen'));
  assert.ok(logistVehicle.includes('LogistVehicleCompletedOrdersHistoryRouteScreen'));
});
