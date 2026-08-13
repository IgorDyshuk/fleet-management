import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

const read = (relativePath) =>
  readFile(new URL(relativePath, root), 'utf8');

test('driver trip surfaces show service class and no removed size field', async () => {
  const sources = await Promise.all([
    read('src/features/driver/components/TripCard.tsx'),
    read('src/features/driver/components/TripDetailsModal.tsx'),
    read('src/features/driver/components/UrgentTripModal.tsx'),
  ]);

  for (const source of sources) {
    assert.match(source, /Статус/);
    assert.match(source, /trip\.serviceClass === 'vip'/);
    assert.doesNotMatch(source, /Габарит|trip\.size/);
  }
});

test('urgent modal keeps the waiting card under the sheet during transitions', async () => {
  const [modal, driverModal, driverScreen] = await Promise.all([
    read('src/features/driver/components/UrgentTripModal.tsx'),
    read('src/features/driver/components/DriverModal.tsx'),
    read('src/features/driver/DriverScreen.tsx'),
  ]);

  assert.match(modal, /const \[isMinimizing, setIsMinimizing\] = useState\(false\)/);
  assert.match(modal, /requestAnimationFrame\(\(\) =>/);
  assert.match(modal, /underlay=\{showTransitionCard \? collapsedCard : null\}/);
  assert.match(modal, /onRequestClose=\{handleMinimize\}/);
  assert.match(driverModal, /underlay\?: ReactNode/);
  assert.match(driverModal, /onRequestClose\?: \(\) => boolean \| void/);
  assert.match(driverModal, /onRequestCloseRef\.current\?\.\(\)/);
  assert.match(driverScreen, /urgentModalMinimized/);
  assert.match(driverScreen, /retainedPendingUrgent/);
});

test('driver mock and shared model expose serviceClass on every trip fixture', async () => {
  const [shared, mockFleet, scenario] = await Promise.all([
    read('../../packages/shared/src/index.ts'),
    read('src/services/fleet/mockFleetService.ts'),
    read('src/services/mock/createMockScenario.ts'),
  ]);

  assert.match(shared, /export type DriverTripServiceClass = 'standard' \| 'vip'/);
  assert.match(shared, /serviceClass: DriverTripServiceClass/);
  assert.doesNotMatch(shared, /size: OrderSize/);
  assert.match(mockFleet, /serviceClass: 'standard'/);
  assert.match(mockFleet, /serviceClass: 'vip'/);
  assert.match(scenario, /serviceClass: order\.serviceClass/);
});
