import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(testDirectory, '../../..');
const readRepositoryFile = (path) => readFile(join(repositoryRoot, path), 'utf8');

const listFilesRecursively = async (directory) => {
  const entries = await readdir(directory, { withFileTypes: true });
  const nestedFiles = await Promise.all(
    entries.map((entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? listFilesRecursively(path) : [path];
    }),
  );
  return nestedFiles.flat();
};

test('shift actions are fixed between active content and bottom tabs', async () => {
  const driverScreen = await readRepositoryFile(
    'apps/fleet-mobile/src/features/driver/DriverScreen.tsx',
  );
  const shiftPanel = await readRepositoryFile(
    'apps/fleet-mobile/src/features/driver/components/ShiftPanel.tsx',
  );

  const workspaceIndex = driverScreen.indexOf('<View style={styles.workspace}>');
  const scrollEndIndex = driverScreen.indexOf('</ScrollView>', workspaceIndex);
  const actionsIndex = driverScreen.indexOf("{activeTab === 'shift' ? (", scrollEndIndex);
  const tabBarIndex = driverScreen.indexOf('styles.tabBar', actionsIndex);
  const actionsBlock = driverScreen.slice(actionsIndex, tabBarIndex);

  assert.ok(workspaceIndex >= 0);
  assert.ok(scrollEndIndex > workspaceIndex);
  assert.ok(actionsIndex > scrollEndIndex);
  assert.ok(tabBarIndex > actionsIndex);
  assert.equal((actionsBlock.match(/<ActionButton/g) ?? []).length, 3);
  for (const label of [
    'Повідомити про поломку',
    'Завершити зміну',
    'Вийти з облікового запису',
  ]) {
    assert.ok(actionsBlock.includes(label));
  }
  assert.equal(shiftPanel.includes('ActionButton'), false);
});

test('vehicle selection has no automatic choice and never duplicates last vehicle', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/features/driver/DriverScreen.tsx',
  );

  assert.ok(
    source.includes(
      "const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null)",
    ),
  );
  assert.ok(source.includes('getOtherVehicles(vehicles, lastVehicle?.id)'));
  assert.ok(source.includes('{otherVehicles.map((vehicle) => {'));
  assert.ok(source.includes('!isVehicleAvailable(selectedVehicle, activeShifts)'));
  assert.ok(source.includes('setSelectedVehicleId(null)'));
  assert.ok(source.includes('disabled={!isLastVehicleAvailable}'));
  assert.ok(source.includes('Борт уже на зміні'));
  assert.ok(source.includes('statusCopy[lastVehicle.operationalStatus]'));
});

test('start-shift confirmation still requires physical keys', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/features/driver/DriverScreen.tsx',
  );

  assert.ok(source.includes('disabled={!keysConfirmed}'));
  assert.ok(source.includes('if (!selectedVehicle || !keysConfirmed)'));
  assert.ok(source.includes('Підтверджую, що прийняв автомобіль і ключі'));
});

test('global error notification is available above screens and native modals', async () => {
  const [rootLayout, driverModal, notification] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/app/_layout.tsx'),
    readRepositoryFile(
      'apps/fleet-mobile/src/features/driver/components/DriverModal.tsx',
    ),
    readRepositoryFile(
      'apps/fleet-mobile/src/components/FleetErrorNotification.tsx',
    ),
  ]);

  assert.ok(rootLayout.includes('<FleetErrorNotification />'));
  assert.ok(driverModal.includes('{visible ? <FleetErrorNotification /> : null}'));
  assert.ok(notification.includes('const AUTO_DISMISS_MS = 8_000'));
  assert.ok(notification.includes('accessibilityRole="alert"'));
  assert.ok(notification.includes('accessibilityLiveRegion="assertive"'));
  assert.ok(notification.includes('clearError()'));
  assert.ok(notification.includes('Закрити повідомлення'));
});

test('logout modal requires acknowledgement when active shift is preserved', async () => {
  const [modal, driverScreen] = await Promise.all([
    readRepositoryFile(
      'apps/fleet-mobile/src/features/driver/components/SignOutModal.tsx',
    ),
    readRepositoryFile(
      'apps/fleet-mobile/src/features/driver/DriverScreen.tsx',
    ),
  ]);

  assert.ok(modal.includes('disabled={!acknowledged || loading}'));
  assert.ok(modal.includes('accessibilityRole="checkbox"'));
  assert.ok(modal.includes('accessibilityState={{ checked: acknowledged }}'));
  assert.ok(modal.includes('Вийти без завершення зміни'));
  assert.ok(modal.includes('Повернутися до рейсів'));
  assert.ok(driverScreen.includes('if (!signOutAcknowledged)'));

  const handlerStart = driverScreen.indexOf('const endShiftAndSignOut');
  const handlerEnd = driverScreen.indexOf('const confirmBreakdown', handlerStart);
  const handler = driverScreen.slice(handlerStart, handlerEnd);
  assert.ok(handler.indexOf('await endShift(currentShift.id)') >= 0);
  assert.ok(handler.indexOf('handleExit()') > handler.indexOf('await endShift(currentShift.id)'));
});

test('urgent modal uses absolute time and submits only one decision', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/features/driver/components/UrgentTripModal.tsx',
  );

  assert.ok(source.includes('Date.now() + RESPONSE_TIME_MS'));
  assert.ok(source.includes('getUrgentDecisionSecondsLeft(deadlineAt)'));
  assert.ok(source.includes('decisionSent.current'));
  assert.ok(source.includes('secondsLeft === 0'));
  assert.ok(source.includes('setInterval(updateTimer, 250)'));
  assert.equal(source.includes('setSecondsLeft((current) =>'), false);
  assert.equal(source.includes('trip.customerName'), false);
  assert.equal(source.includes('trip.customerPhone'), false);
});

test('completed trip details hide personal data', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/features/driver/components/TripDetailsModal.tsx',
  );

  assert.ok(source.includes("const hidesPersonalData = trip.status === 'completed'"));
  assert.ok(source.includes('{!hidesPersonalData ? ('));
  assert.ok(source.includes('Контактні дані приховано після завершення рейсу.'));
});

test('reason pickers enforce comment for other and reset stale modal state', async () => {
  const [picker, urgentModal, driverScreen] = await Promise.all([
    readRepositoryFile(
      'apps/fleet-mobile/src/features/driver/components/ReasonPickerModal.tsx',
    ),
    readRepositoryFile(
      'apps/fleet-mobile/src/features/driver/components/UrgentTripModal.tsx',
    ),
    readRepositoryFile(
      'apps/fleet-mobile/src/features/driver/DriverScreen.tsx',
    ),
  ]);

  assert.ok(picker.includes("const requiresComment = selectedReason === 'other'"));
  assert.ok(picker.includes('Boolean(comment.trim())'));
  assert.ok(urgentModal.includes('setSelectedReason(null)'));
  assert.ok(urgentModal.includes("if (reason !== 'other')"));
  assert.ok(driverScreen.includes('setBreakdownReason(null)'));
  assert.ok(driverScreen.includes("if (reason !== 'other')"));
});

test('role routes guard driver and logist screens', async () => {
  const [driverRoute, driverScreen, logistScreen, home] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/app/driver.tsx'),
    readRepositoryFile(
      'apps/fleet-mobile/src/features/driver/DriverScreen.tsx',
    ),
    readRepositoryFile('apps/fleet-mobile/src/app/logist.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/app/index.tsx'),
  ]);

  assert.ok(driverRoute.includes('DriverScreen as default'));
  assert.ok(driverScreen.includes("currentUser.role !== 'driver'"));
  assert.ok(logistScreen.includes("currentUser.role !== 'logist'"));
  assert.ok(home.includes("route: '/driver'"));
  assert.ok(home.includes("route: '/logist'"));
});

test('GPS and map SDK runtime remain outside the Core MVP', async () => {
  const sourceRoot = join(repositoryRoot, 'apps/fleet-mobile/src');
  const sourceFiles = (await listFilesRecursively(sourceRoot)).filter((path) =>
    /\.(ts|tsx)$/.test(path),
  );
  const runtimeSource = (
    await Promise.all(sourceFiles.map((path) => readFile(path, 'utf8')))
  ).join('\n');
  const [appConfig, packageJson, gpsBacklog] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/app.json'),
    readRepositoryFile('apps/fleet-mobile/package.json'),
    readRepositoryFile('docs/gps-backlog.md'),
  ]);

  for (const forbiddenRuntimeToken of [
    'expo-location',
    'expo-task-manager',
    'react-native-maps',
    'startLocationUpdatesAsync',
    'requestBackgroundPermissionsAsync',
    'UIBackgroundModes',
    'ACCESS_BACKGROUND_LOCATION',
  ]) {
    assert.equal(runtimeSource.includes(forbiddenRuntimeToken), false);
    assert.equal(appConfig.includes(forbiddenRuntimeToken), false);
    assert.equal(packageJson.includes(forbiddenRuntimeToken), false);
  }
  assert.ok(gpsBacklog.includes('GPS пока не реализуется в production-коде'));
});

test('documentation links exist and driver copy matches implemented transitions', async () => {
  const [readme, driverFlow, backendRequirements] = await Promise.all([
    readRepositoryFile('README.md'),
    readRepositoryFile('docs/driver-flow.md'),
    readRepositoryFile('docs/backend-requirements.md'),
  ]);
  const markdownLinks = [...readme.matchAll(/\]\((\.\/[^)]+)\)/g)].map(
    (match) => match[1].slice(2),
  );

  assert.ok(markdownLinks.length > 0);
  for (const path of markdownLinks) {
    assert.ok((await readRepositoryFile(path)).length > 0, `Missing README link: ${path}`);
  }

  for (const status of [
    'assigned',
    'departed_to_pickup',
    'arrived_pickup',
    'departed_to_destination',
    'completed',
  ]) {
    assert.ok(driverFlow.includes(status));
  }
  assert.ok(driverFlow.includes('`Виїхав до місця доставки`'));
  assert.ok(driverFlow.includes('`Завершив рейс`'));
  assert.ok(backendRequirements.includes('activeShiftHandling=preserve'));
  assert.ok(backendRequirements.includes('POST /shifts/current/end-and-logout'));
  assert.ok(backendRequirements.includes('Idempotency-Key'));
});

test('shared action buttons keep centered labels and disabled/loading semantics', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/components/ActionButton.tsx',
  );

  assert.ok(source.includes('const isDisabled = disabled || loading'));
  assert.ok(source.includes('disabled={isDisabled}'));
  assert.ok(source.includes("textAlign: 'center'"));
  assert.ok(source.includes('pressed && !isDisabled'));
});
