import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('vehicle detail limits history preview and opens the full route only when needed', async () => {
  const detail = await read('src/features/admin/AdminVehicleDetailScreen.tsx');

  assert.ok(detail.includes('VEHICLE_HISTORY_PREVIEW_LIMIT'));
  assert.ok(detail.includes('getVehicleHistoryPreview(vehicleHistoryEvents)'));
  assert.ok(detail.includes('vehicleHistoryEvents.length > VEHICLE_HISTORY_PREVIEW_LIMIT'));
  assert.ok(detail.includes('Вся історія'));
  assert.ok(detail.includes('onOpenVehicleHistory(vehicle.id)'));
});

test('admin and logist get their own role-safe full vehicle history routes', async () => {
  const [adminScreen, routes, layout, adminRoute, logistRoute] = await Promise.all([
    read('src/features/admin/AdminScreen.tsx'),
    read('src/features/admin/AdminRouteScreens.tsx'),
    read('src/app/(app)/_layout.tsx'),
    read('src/app/(app)/admin/vehicles/[vehicleId]/history.tsx'),
    read('src/app/(app)/logist/resources/[vehicleId]/history.tsx'),
  ]);

  assert.ok(routes.includes('AdminVehicleHistoryRouteScreen'));
  assert.ok(routes.includes('LogistVehicleHistoryRouteScreen'));
  assert.ok(routes.includes('`/(app)/admin/vehicles/${nextVehicleId}/history`'));
  assert.ok(routes.includes('`/(app)/logist/resources/${nextVehicleId}/history`'));
  assert.ok(adminScreen.includes('`/(app)/admin/vehicles/${nextVehicleId}/history`'));
  assert.ok(layout.includes('admin/vehicles/[vehicleId]/history'));
  assert.ok(layout.includes('logist/resources/[vehicleId]/history'));
  assert.ok(adminRoute.includes('AdminVehicleHistoryRouteScreen'));
  assert.ok(logistRoute.includes('LogistVehicleHistoryRouteScreen'));
});

test('full vehicle history supports loading, empty, error and pull-to-refresh', async () => {
  const [screen, card] = await Promise.all([
    read('src/features/admin/VehicleHistoryScreen.tsx'),
    read('src/features/admin/VehicleHistoryCard.tsx'),
  ]);

  assert.ok(screen.includes('FlatList'));
  assert.ok(screen.includes('RefreshControl'));
  assert.ok(screen.includes("status === 'loading'"));
  assert.ok(screen.includes("status === 'error'"));
  assert.ok(screen.includes("status === 'not_found'"));
  assert.ok(card.includes('Історії борта ще немає'));
  assert.ok(screen.includes('onRefresh={() => void refresh()}'));
  assert.ok(screen.includes('buildVehicleHistoryEvents'));
  assert.ok(screen.includes('<VehicleHistoryCard events={item} />'));
});
