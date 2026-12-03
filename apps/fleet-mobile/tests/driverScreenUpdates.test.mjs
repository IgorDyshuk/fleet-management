import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

const read = (relativePath) =>
  readFile(new URL(relativePath, root), 'utf8');

test('driver fleet state is scoped to the authenticated account lifecycle', async () => {
  const provider = await read('src/state/FleetProvider.tsx');

  assert.match(provider, /const scopeKey = JSON\.stringify\(\[/);
  assert.match(provider, /currentUser\?\.id \?\? null/);
  assert.match(provider, /currentUser\?\.role \?\? null/);
  assert.match(provider, /<SessionFleetProvider key=\{scopeKey\}/);
  assert.match(provider, /sessionScope\.run\(\(\) => service\.getBootstrapState\(\)\)/);
  assert.match(provider, /if \(!sessionScope\.isActive\) return/);
  assert.match(provider, /sessionScope\.deactivate\(\)/);
});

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
  assert.match(modal, /onRequestClose=\{modalPage === 'breakdown'/);
  assert.match(modal, /returnToRejectionFromBreakdown\(\)/);
  assert.match(modal, /: handleMinimize\}/);
  assert.match(driverModal, /underlay\?: ReactNode/);
  assert.match(driverModal, /onRequestClose\?: \(\) => boolean \| void/);
  assert.match(driverModal, /onRequestCloseRef\.current\?\.\(\)/);
  assert.match(driverScreen, /urgentModalMinimized/);
  assert.match(driverScreen, /retainedPendingUrgent/);
});

test('urgent assignment alert is owned by the driver workspace, not the collapsible modal', async () => {
  const [alert, eligibility, screen] = await Promise.all([
    read('src/features/driver/UrgentTripAlert.tsx'),
    read('src/features/driver/driverUrgentTripAlert.ts'),
    read('src/features/driver/DriverScreen.tsx'),
  ]);

  assert.match(alert, /useAudioPlayer\(urgentAssignmentAlert\)/);
  assert.doesNotMatch(alert, /setInterval/);
  assert.match(alert, /\[player, secondsLeft, shouldPlay, trip\?\.id\]/);
  assert.match(screen, /const urgentSecondsLeft = useUrgentCountdown\(urgentTripForModal\)/);
  assert.match(screen, /secondsLeft=\{urgentSecondsLeft\}/);
  assert.match(screen, /secondsLeft=\{urgentSecondsLeft \?\? 0\}/);
  assert.match(alert, /playsInSilentMode: false/);
  assert.match(alert, /shouldPlayInBackground: false/);
  assert.match(alert, /interruptionMode: 'mixWithOthers'/);
  assert.match(alert, /isReady[\s\S]*soundEnabled[\s\S]*shouldPlayDriverUrgentTripAlert/);
  assert.match(eligibility, /appState === 'active'/);
  assert.match(eligibility, /trip\?\.priority === 'urgent'/);
  assert.match(eligibility, /trip\.status === 'pending_driver'/);
  assert.doesNotMatch(eligibility, /minimized:/);
  assert.match(screen, /<UrgentTripAlert/);
  assert.match(screen, /closingTripId=\{closingUrgentTrip\?\.trip\.id \?\? null\}/);
});

test('urgent timeout starts the slide-out before its server recovery finishes', async () => {
  const [driverScreen, urgentModal, fleetProvider] = await Promise.all([
    read('src/features/driver/DriverScreen.tsx'),
    read('src/features/driver/components/UrgentTripModal.tsx'),
    read('src/state/FleetProvider.tsx'),
  ]);

  assert.match(driverScreen, /closeBeforeRequest = false/);
  assert.match(driverScreen, /visible: !closeBeforeRequest/);
  assert.match(
    driverScreen,
    /rejectUrgentTrip\(urgentTripForModal\.id, 'timeout'\)[\s\S]*?true,/,
  );
  assert.match(urgentModal, /do not retry and churn the closing presentation/);
  assert.doesNotMatch(urgentModal, /timeoutSent\.current = false/);
  assert.match(driverScreen, /reportInfo\(\{/);
  assert.match(driverScreen, /Час на відповідь завершився/);
  assert.match(driverScreen, /Пропозицію передано логісту для подальших дій/);
  assert.match(fleetProvider, /if \(reason === 'timeout'\)/);
  assert.match(fleetProvider, /not a driver error/);
});

test('remote logist cancellation closes the driver offer and uses an info notice', async () => {
  const [driverScreen, lifecycle] = await Promise.all([
    read('src/features/driver/DriverScreen.tsx'),
    read('src/features/driver/driverUrgentModalLifecycle.ts'),
  ]);

  assert.match(driverScreen, /isRemoteUrgentAssignmentCancellation/);
  assert.match(driverScreen, /Замовлення скасовано/);
  assert.match(driverScreen, /скасовано логістом/);
  assert.match(driverScreen, /Замовлення \$\{previousTrip\?\.orderNumber/);
  assert.match(driverScreen, /trips\.find\(\(trip\) => trip\.id === previousTrip\.id\)/);
  assert.match(driverScreen, /locallyDecidedUrgentTripIds/);
  assert.match(driverScreen, /locallyDecidedUrgentTripIds\.current\.has\(previousTrip\.id\)/);
  assert.match(lifecycle, /currentTrip\.status === 'cancelled'/);
  assert.doesNotMatch(lifecycle, /currentTrip\.status === 'rejected'/);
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

test('driver logout waits for the sign-out sheet to close before ending the session', async () => {
  const [screen, modal] = await Promise.all([
    read('src/features/driver/DriverScreen.tsx'),
    read('src/features/driver/components/SignOutModal.tsx'),
  ]);
  const request = screen.slice(screen.indexOf('const requestSignOutAfterClose'), screen.indexOf('const finishSignOutClose'));
  assert.match(request, /setShowSignOut\(false\)/);
  assert.doesNotMatch(request, /await signOut|await endShiftAndSignOut|router\./);
  assert.match(screen, /onClosed=\{finishSignOutClose\}/);
  assert.match(screen, /onEndShiftAndSignOut=\{\(\) => requestSignOutAfterClose\('end_shift'\)\}/);
  assert.match(screen, /onSignOutWithoutEnding=\{\(\) => requestSignOutAfterClose\('preserve_shift'\)\}/);
  assert.match(modal, /onClosed=\{onClosed\}/);
  assert.match(screen, /if \(!success\) setShowSignOut\(true\)/);
});
