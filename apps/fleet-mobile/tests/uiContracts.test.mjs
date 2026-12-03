import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

test('shift actions stay fixed inside the animated shift page above bottom tabs', async () => {
  const driverScreen = await readRepositoryFile(
    'apps/fleet-mobile/src/features/driver/DriverScreen.tsx',
  );
  const shiftPanel = await readRepositoryFile(
    'apps/fleet-mobile/src/features/driver/components/ShiftPanel.tsx',
  );

  const workspaceIndex = driverScreen.indexOf('key="driver-active-workspace"');
  const pagerIndex = driverScreen.indexOf('styles.tabPagesViewport', workspaceIndex);
  const shiftPanelIndex = driverScreen.indexOf('<ShiftPanel', pagerIndex);
  const shiftScrollEndIndex = driverScreen.indexOf('</ScrollView>', shiftPanelIndex);
  const actionsIndex = driverScreen.indexOf(
    '<View style={styles.shiftActionsBar}>',
    shiftScrollEndIndex,
  );
  const tabBarIndex = driverScreen.indexOf('styles.tabBarDock', actionsIndex);
  const actionsBlock = driverScreen.slice(actionsIndex, tabBarIndex);

  assert.ok(workspaceIndex >= 0);
  assert.ok(pagerIndex > workspaceIndex);
  assert.ok(shiftPanelIndex > pagerIndex);
  assert.ok(shiftScrollEndIndex > shiftPanelIndex);
  assert.ok(actionsIndex > shiftScrollEndIndex);
  assert.ok(tabBarIndex > actionsIndex);
  assert.equal((driverScreen.match(/style=\{styles\.tabPageScroll\}/g) ?? []).length, 2);
  assert.equal((actionsBlock.match(/<ActionButton/g) ?? []).length, 3);
  for (const label of [
    'Повідомити про поломку',
    'Завершити зміну',
    'Вийти з облікового запису',
  ]) {
    assert.ok(actionsBlock.includes(label));
  }
  assert.equal(shiftPanel.includes('ActionButton'), false);
  assert.ok(driverScreen.includes("active={activeTab === 'shift'}"));
  assert.ok(shiftPanel.includes('if (!active)'));
  assert.equal(shiftPanel.includes('Стан застосунку'), false);
  assert.equal(shiftPanel.includes('З’єднання'), false);
  assert.ok(driverScreen.includes('styles.shiftNotificationsSpacing'));
  assert.ok(driverScreen.includes('shiftNotificationsSpacing: { gap: 14, marginTop: 14 }'));

  const actionsStyleStart = driverScreen.indexOf('shiftActionsBar: {');
  const contentHeadingStyleStart = driverScreen.indexOf(
    'contentHeading: {',
    actionsStyleStart,
  );
  const actionsStyle = driverScreen.slice(actionsStyleStart, contentHeadingStyleStart);

  assert.ok(actionsStyle.includes('backgroundColor: colors.canvas'));
  assert.equal(actionsStyle.includes('borderTopWidth'), false);
});

test('driver screen does not render shift lifecycle journal in the driver workspace', async () => {
  const driverScreen = await readRepositoryFile(
    'apps/fleet-mobile/src/features/driver/DriverScreen.tsx',
  );
  const driverUtils = await readRepositoryFile(
    'apps/fleet-mobile/src/features/driver/driverUtils.ts',
  );

  assert.equal(driverScreen.includes('buildDriverShiftJournal'), false);
  assert.equal(driverScreen.includes('Останні дії зміни'), false);
  assert.equal(driverScreen.includes('<DriverShiftJournal'), false);
  assert.ok(driverUtils.includes('Зміну розпочато'));
  assert.ok(driverUtils.includes('Зміну завершено'));
  assert.ok(driverUtils.includes('Зміну завершено достроково'));
  assert.equal(driverScreen.includes('shift.started'), false);
  assert.equal(driverScreen.includes('force_ended'), false);
});

test('driver tabs use a compact floating capsule with platform icons', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/features/driver/DriverScreen.tsx',
  );

  assert.ok(source.includes("SymbolView, type SymbolViewProps } from 'expo-symbols'"));
  assert.ok(source.includes('styles.tabBarDock'));
  assert.ok(source.includes("ios: 'list.bullet.rectangle'"));
  assert.ok(source.includes("android: 'route'"));
  assert.ok(source.includes("ios: 'person.crop.circle'"));
  assert.ok(source.includes("android: 'person'"));
  assert.equal((source.match(/accessibilityRole="tab"/g) ?? []).length, 2);
  assert.ok(source.includes("accessibilityState={{ selected: activeTab === 'trips' }}"));
  assert.ok(source.includes("accessibilityState={{ selected: activeTab === 'shift' }}"));

  const dockStyleStart = source.indexOf('tabBarDock: {');
  const tabBarStyleStart = source.indexOf('tabBar: {', dockStyleStart);
  const tabStyleStart = source.indexOf('tab: {', tabBarStyleStart);
  const dockStyle = source.slice(dockStyleStart, tabBarStyleStart);
  const tabBarStyle = source.slice(tabBarStyleStart, tabStyleStart);

  assert.ok(dockStyle.includes("backgroundColor: 'transparent'"));
  assert.ok(tabBarStyle.includes('maxWidth: 312'));
  assert.ok(tabBarStyle.includes('borderRadius: 28'));
  assert.ok(tabBarStyle.includes('backgroundColor: colors.surface'));
  assert.ok(tabBarStyle.includes('...shadows.floating'));
  assert.equal(tabBarStyle.includes('borderTopWidth'), false);
});

test('all routes and driver tabs use the shared directional page motion', async () => {
  const [rootLayout, appLayout, authLayout, motion, driverScreen] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/app/_layout.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/app/(auth)/_layout.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/constants/motion.ts'),
    readRepositoryFile(
      'apps/fleet-mobile/src/features/driver/DriverScreen.tsx',
    ),
  ]);

  assert.ok(rootLayout.includes('...APP_SCREEN_TRANSITION_OPTIONS'));
  assert.ok(rootLayout.includes('name="index"'));
  assert.ok(rootLayout.includes("animationTypeForReplace: 'pop'"));
  assert.ok(rootLayout.includes('name="(auth)"'));
  assert.ok(rootLayout.includes('name="(app)"'));
  assert.equal(
    (rootLayout.match(/animationTypeForReplace: 'push'/g) ?? []).length,
    1,
  );
  assert.ok(appLayout.includes('...APP_SCREEN_TRANSITION_OPTIONS'));
  assert.ok(authLayout.includes('...APP_SCREEN_TRANSITION_OPTIONS'));
  assert.ok(appLayout.includes('name="driver"'));
  assert.ok(appLayout.includes('name="logist"'));
  assert.ok(appLayout.includes('name="admin"'));
  assert.ok(appLayout.includes('name="unsupported-role"'));
  assert.ok(motion.includes("animation: 'ios_from_right'"));
  assert.ok(motion.includes("gestureDirection: 'horizontal'"));
  assert.ok(motion.includes('APP_PAGE_TRANSITION_DURATION_MS = 360'));
  assert.ok(motion.includes('APP_PAGE_TRANSITION_EASING'));

  assert.ok(driverScreen.includes('const tabProgress = useSharedValue(0)'));
  assert.ok(driverScreen.includes("withTiming(activeTab === 'shift' ? 1 : 0"));
  assert.ok(driverScreen.includes('duration: APP_PAGE_TRANSITION_DURATION_MS'));
  assert.ok(driverScreen.includes('easing: APP_PAGE_TRANSITION_EASING'));
  assert.ok(driverScreen.includes('reduceMotion: ReduceMotion.System'));
  assert.ok(
    driverScreen.includes(
      'transform: [{ translateX: -tabProgress.value * viewportWidth }]',
    ),
  );
  assert.ok(
    driverScreen.includes(
      'translateX: tabProgress.value * (tabWidth + TAB_BAR_GAP)',
    ),
  );
  assert.ok(driverScreen.includes('styles.tabSelectionIndicator'));
  assert.ok(driverScreen.includes("overflow: 'hidden'"));
  assert.ok(driverScreen.includes("importantForAccessibility={"));
  assert.ok(driverScreen.includes("'no-hide-descendants'"));
  assert.ok(driverScreen.includes('key="driver-vehicle-selection"'));
  assert.ok(driverScreen.includes('PAGE_ENTER_FROM_LEFT'));
  assert.ok(driverScreen.includes('PAGE_ENTER_FROM_RIGHT'));
  assert.ok(driverScreen.includes('PAGE_EXIT_TO_LEFT'));
  assert.ok(driverScreen.includes('PAGE_EXIT_TO_RIGHT'));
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
  assert.ok(
    source.includes(
      '!isVehicleAvailable(selectedVehicle, activeShifts, currentUser?.id)',
    ),
  );
  assert.ok(source.includes('setSelectedVehicleId(null)'));
  assert.ok(source.includes('disabled={!isLastVehicleAvailable}'));
  assert.ok(source.includes('Борт зайнятий іншим водієм'));
  assert.ok(source.includes('statusCopy[lastVehicle.operationalStatus]'));
  assert.ok(source.includes('lastVehicleAssignedDriver'));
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
  assert.ok(notification.includes("notification.tone === 'error' ? 'assertive' : 'polite'"));
  assert.ok(notification.includes('reportedInfo'));
  assert.ok(notification.includes('clearError()'));
  assert.ok(notification.includes('Закрити повідомлення'));
});

test('driver modals animate smoothly and support every dismiss gesture', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/features/driver/components/DriverModal.tsx',
  );

  assert.ok(source.includes('animationType="none"'));
  assert.equal(source.includes('animationType="slide"'), false);
  assert.equal(source.includes('animationType="fade"'), false);
  assert.ok(source.includes('backgroundColor: colors.backdrop'));
  assert.ok(source.includes("from 'react-native-reanimated'"));
  assert.ok(source.includes("from 'react-native-worklets'"));
  assert.ok(source.includes('useSharedValue(0)'));
  assert.ok(source.includes('scheduleOnUI((sheetHiddenOffset: number, backdropDuration: number, sheetDuration: number)'));
  assert.ok(source.includes('backdropOpacity.value = withTiming(1'));
  assert.ok(source.includes('sheetTranslateY.value = withSpring(0'));
  assert.ok(source.includes('dampingRatio: 1'));
  assert.ok(source.includes('reduceMotion: ReduceMotion.System'));
  assert.ok(source.includes('const SHEET_OPEN_DURATION_MS = 420'));
  assert.ok(source.includes('const FAST_SHEET_OPEN_DURATION_MS = 180'));
  assert.ok(source.includes('const SHEET_CLOSE_DURATION_MS = 420'));
  assert.ok(source.includes('onLayout={rememberSheetHeight}'));
  assert.ok(source.includes('sheetHeightRef.current + SHEET_EDGE_GAP'));
  assert.ok(source.includes('onShow={handleModalShow}'));
  assert.ok(source.includes('hasMeasuredSheetRef.current'));
  assert.ok(source.includes('hasStartedOpeningRef.current'));
  assert.ok(source.includes('opacity: backdropOpacity.value'));
  assert.ok(source.includes('translateY: sheetTranslateY.value'));
  assert.equal(source.includes('Animated.timing'), false);
  assert.ok(source.includes('startOpeningAnimation();'));
  assert.ok(source.includes('visible={isPresented}'));
  assert.ok(source.includes('closeSignal?: number'));
  assert.ok(source.includes('closeSignalRef'));
  assert.ok(source.includes('animateClose(false)'));
  assert.ok(source.includes('animateClose(false)'));
  assert.ok(source.includes('onPress={requestClose}'));
  assert.ok(source.includes('const canDismiss = dismissible && Boolean(onClose || onRequestClose)'));
  assert.ok(source.includes('onRequestClose?: () => boolean | void'));
  assert.ok(source.includes('onRequestCloseRef.current?.()'));
  assert.ok(source.includes('if (onRequestCloseRef.current?.())'));
  assert.ok(source.includes('disabled={!canDismiss}'));
  assert.ok(source.includes('onRequestClose={canDismiss ? requestClose : undefined}'));
  assert.ok(source.includes('showCloseButton?: boolean'));
  assert.ok(source.includes("openingAnimationSpeed?: 'default' | 'fast'"));
  assert.ok(source.includes('canDismiss && showCloseButton'));
  assert.ok(source.includes('underlay?: ReactNode'));
  assert.ok(source.includes('pointerEvents="none" style={styles.underlay}'));
  assert.ok(source.includes('onMoveShouldSetResponder={shouldStartSwipe}'));
  assert.ok(source.includes('onResponderMove={moveSheetWithSwipe}'));
  assert.ok(source.includes('onResponderRelease={finishSwipe}'));
  assert.ok(source.includes('SWIPE_DISMISS_DISTANCE'));
  assert.ok(source.includes('onResponderTerminate={restoreSheetPosition}'));
  assert.ok(source.includes('<Text style={styles.closeIcon}>×</Text>'));
  assert.equal(source.includes('>Закрити</Text>'), false);
  assert.equal(source.includes('BlurView'), false);
  assert.ok(source.includes('useSafeAreaInsets()'));
  assert.ok(source.includes('Math.max(insets.bottom, 18)'));
  assert.ok(source.includes('!footer && {'));
  assert.ok(source.includes('accessibilityElementsHidden'));
  assert.ok(source.includes('importantForAccessibility="no-hide-descendants"'));

  assert.ok(source.includes('resolveModalCloseCompletion({'));
  assert.ok(source.includes('resolveModalVisibilityTransition({'));
  assert.ok(source.includes("if (transition === 'resume')"));
  assert.ok(source.includes("if (transition === 'close')"));
  assert.ok(source.includes("if (completion === 'ignore')"));
  assert.ok(source.includes("if (completion === 'resume')"));
  assert.ok(source.includes('resumeOpeningAnimation();'));
  assert.ok(source.includes('activeCloseTokenRef.current += 1'));
  assert.ok(source.includes('isClosingRef.current = false'));
  assert.ok(source.includes('visibilityRevisionRef.current += 1'));
  assert.ok(source.includes(
    'canStartModalSwipe(canDismiss, isClosingRef.current)',
  ));
  assert.equal(source.includes('scheduleOnRN('), false);
  assert.equal(source.includes('animationCloseToken'), false);
  assert.ok(source.includes('onCloseRef.current?.()'));
  assert.ok(source.includes('pendingClosedNotificationRef.current = true'));
  assert.ok(source.includes('onClosedRef.current?.()'));
  assert.ok(source.includes('const CLOSE_COMPLETION_FALLBACK_MS'));
  assert.ok(source.includes('const closeFallbackTimerRef'));
  assert.ok(source.includes('const clearCloseFallback'));
  assert.ok(source.includes('closeFallbackTokenRef.current = closeToken'));
  assert.ok(source.includes('setTimeout(() => {'));
  assert.ok(source.includes('clearCloseFallback(closeToken)'));
  const presentationRelease = source.indexOf('setRetainPresentation(false)');
  const parentClose = source.indexOf(
    'onCloseRef.current?.()',
    presentationRelease,
  );
  assert.ok(presentationRelease >= 0);
  assert.ok(parentClose > presentationRelease);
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
  assert.ok(handler.indexOf('await endShiftAndLogout(currentShift.id)') >= 0);
  assert.ok(
    handler.indexOf('await completeExternalSignOut()') >
      handler.indexOf('await endShiftAndLogout(currentShift.id)'),
  );
});

test('urgent modal uses absolute time and submits only one decision', async () => {
  const [source, reasons] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/driver/components/UrgentTripModal.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/services/orders/urgentRejectionPresentation.ts'),
  ]);

  const clock = await readRepositoryFile('apps/fleet-mobile/src/features/driver/useUrgentCountdown.ts');
  assert.ok(clock.includes('getUrgentCountdownFrame(deadlineAt, Date.now())'));
  assert.ok(source.includes('secondsLeft: number'));
  assert.ok(source.includes('decisionSent.current'));
  assert.ok(source.includes('secondsLeft === 0'));
  assert.ok(clock.includes('setTimeout(update, next.nextTickInMs)'));
  assert.ok(!source.includes('setInterval(updateTimer, 250)'));
  assert.ok(source.includes('const [showRejection, setShowRejection]'));
  assert.ok(source.includes("modalPage === 'breakdown' ?"));
  assert.ok(source.includes("showRejection\n              ? 'Причина відмови'"));
  assert.ok(source.includes('onPress={closeRejection}'));
  assert.ok(source.includes('contentTransitionKey={modalPage}'));
  assert.ok(source.includes('urgentDriverRejectionOptions'));
  assert.ok(reasons.includes("value: 'order_conditions_mismatch'"));
  assert.ok(reasons.includes("value: 'driver_unavailable'"));
  assert.ok(reasons.includes("value: 'vehicle_problem'"));
  assert.ok(source.includes('onReportVehicleProblem'));
  assert.ok(source.includes('Підтвердити несправність?'));
  assert.ok(source.includes('Підтвердити поломку'));
  assert.ok(source.includes('openBreakdownConfirmationAfterClose'));
  assert.ok(source.includes('showBreakdownPage'));
  assert.ok(source.includes("modalPage === 'breakdown'"));
  assert.ok(source.includes('returnToRejectionFromBreakdown'));
  assert.equal(source.includes('<ReasonPickerModal<BreakdownReason>'), false);
  assert.ok(source.includes('returnToBreakdownPickerAfterClose'));
  assert.ok(source.includes('handleBreakdownConfirmationClosed'));
  assert.equal(source.includes('visible={!showRejection}'), false);
  assert.equal(source.includes('setSecondsLeft((current) =>'), false);
  assert.equal(source.includes('trip.customerName'), false);
  assert.equal(source.includes('trip.customerPhone'), false);
});

test('urgent modal can be collapsed without losing the pending decision', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/features/driver/components/UrgentTripModal.tsx',
  );

  assert.ok(source.includes('minimized?: boolean'));
  assert.ok(source.includes('onMinimize?()'));
  assert.ok(source.includes('onExpand?()'));
  assert.ok(source.includes('Очікує відповіді'));
  assert.ok(source.includes('Відкрити'));
  assert.ok(source.includes('Згорнути пропозицію'));
  assert.ok(source.includes('dismissible={!loading}'));
  assert.ok(source.includes(': handleMinimize}'));
  assert.ok(source.includes('underlay={showTransitionCard ? collapsedCard : null}'));
  assert.ok(source.includes('const [isMinimizing, setIsMinimizing] = useState(false)'));
  assert.ok(source.includes('requestAnimationFrame(() =>'));
  assert.ok(source.includes('return true;'));
  assert.ok(source.includes("showCloseButton={modalPage !== 'offer'}"));
  assert.ok(source.includes('bottom: insets.bottom + 68'));
  assert.equal(source.includes('top: 12'), false);
  assert.ok(source.includes('const modalPage = showBreakdownPage'));
});

test('urgent driver decisions keep the sheet mounted until its slide-out completes', async () => {
  const [driverScreen, urgentModal] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/driver/DriverScreen.tsx'),
    readRepositoryFile(
      'apps/fleet-mobile/src/features/driver/components/UrgentTripModal.tsx',
    ),
  ]);

  assert.ok(driverScreen.includes('closingUrgentTrip'));
  assert.ok(driverScreen.includes('retainedPendingUrgent'));
  assert.ok(driverScreen.includes('getUrgentTripForModal'));
  assert.ok(driverScreen.includes('isUrgentModalVisible'));
  assert.ok(driverScreen.includes('same render cycle'));
  assert.ok(driverScreen.includes('animationComplete'));
  assert.ok(driverScreen.includes('Keep the modal mounted for one render'));
  assert.ok(driverScreen.includes('setTimeout(() =>'));
  assert.ok(driverScreen.includes('visible={urgentModalVisible}'));
  assert.ok(driverScreen.includes('{urgentTripModal}'));
  assert.ok(urgentModal.includes('visible?: boolean'));
  assert.ok(urgentModal.includes('onClosed={handleUrgentModalClosed}'));
  assert.ok(urgentModal.includes('onClosed={handleBreakdownConfirmationClosed}'));
  assert.ok(urgentModal.includes('visible={visible && !minimized && showBreakdownConfirmation}'));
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
  assert.ok(picker.includes('onPress={close}'));
  assert.ok(urgentModal.includes('setSelectedReason(null)'));
  assert.ok(urgentModal.includes("if (option.value !== 'other')"));
  assert.ok(urgentModal.includes('setBreakdownReason(null)'));
  assert.ok(urgentModal.includes('setBreakdownComment(\'\')'));
  assert.ok(urgentModal.includes('setShowBreakdownPage(false)'));
  assert.ok(driverScreen.includes('setBreakdownReason(null)'));
  assert.ok(driverScreen.includes("if (reason !== 'other')"));
  assert.ok(driverScreen.includes('openBreakdownConfirmationAfterClose'));
  assert.ok(driverScreen.includes('returnToBreakdownPickerAfterClose'));
  assert.ok(driverScreen.includes('handleBreakdownPickerClosed'));
  assert.ok(driverScreen.includes('handleBreakdownConfirmationClosed'));
  assert.ok(driverScreen.includes('Підтвердити несправність?'));
  assert.ok(driverScreen.includes('Підтвердити поломку'));
  assert.ok(driverScreen.includes('onClosed={handleBreakdownPickerClosed}'));
  assert.ok(driverScreen.includes('onClosed={handleBreakdownConfirmationClosed}'));
  assert.ok(driverScreen.includes('setShowBreakdownConfirmation(false)'));
  assert.ok((driverScreen.match(/setShowBreakdown\(true\)/g) ?? []).length >= 3);
});

test('session and role routes guard every mobile workspace', async () => {
  const [
    driverRoute,
    driverScreen,
    rawLogistScreen,
    home,
    appLayout,
    authRoutes,
  ] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/app/(app)/driver.tsx'),
    readRepositoryFile(
      'apps/fleet-mobile/src/features/driver/DriverScreen.tsx',
    ),
    readRepositoryFile('apps/fleet-mobile/src/features/logist/LogistScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/app/index.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/navigation/authRoutes.ts'),
  ]);
  const logistScreen = rawLogistScreen.replaceAll('"', "'");

  assert.ok(driverRoute.includes('DriverScreen as default'));
  assert.ok(driverScreen.includes("currentUser.role !== 'driver'"));
  assert.ok(logistScreen.includes("currentUser.role !== 'logist'"));
  assert.ok(home.includes("state.status === 'bootstrapping'"));
  assert.ok(home.includes('resolveAuthDestination(state)'));
  assert.equal(home.includes('demoAccounts'), false);
  assert.equal(home.includes('signInDemo'), false);
  assert.ok(appLayout.includes('getAuthDestinationScreenName(destination)'));
  assert.ok(appLayout.includes('complete-admin-profile'));
  assert.ok(authRoutes.includes("admin: '/(app)/admin'"));
  assert.ok(authRoutes.includes("dispatcher: '/(app)/dispatcher'"));
});

test('native app identifiers stay stable on iOS and Android', async () => {
  const appConfig = JSON.parse(
    await readRepositoryFile('apps/fleet-mobile/app.json'),
  );

  assert.equal(
    appConfig.expo.ios.bundleIdentifier,
    'com.igordyshuk.projectfleet',
  );
  assert.equal(
    appConfig.expo.android.package,
    'com.igordyshuk.projectfleet',
  );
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

  assert.ok(source.includes('children: string'));
  assert.ok(source.includes('const resolvedAccessibilityLabel = accessibilityLabel ?? children'));
  assert.ok(source.includes('accessibilityLabel={resolvedAccessibilityLabel}'));
  assert.ok(source.includes('const isDisabled = disabled || loading'));
  assert.ok(source.includes('accessibilityState={{ disabled: isDisabled, busy: loading }}'));
  assert.ok(source.includes('disabled={isDisabled}'));
  assert.ok(source.includes("textAlign: 'center'"));
  assert.ok(source.includes('pressed && !isDisabled'));
  assert.ok(source.includes('borderColor: colors.borderInteractive'));
});

test('mobile UI uses the shared high-contrast visual theme', async () => {
  const sourceRoot = join(repositoryRoot, 'apps/fleet-mobile/src');
  const sourceFiles = (await listFilesRecursively(sourceRoot)).filter((path) =>
    /\.(ts|tsx)$/.test(path),
  );
  const themePath = join(sourceRoot, 'constants/theme.ts');
  const rawColorPattern = /#[\da-f]{3,8}\b|rgba?\(/i;

  for (const path of sourceFiles) {
    if (path === themePath) {
      continue;
    }

    const source = await readFile(path, 'utf8');
    assert.equal(
      rawColorPattern.test(source),
      false,
      `Raw color found outside the shared theme: ${path}`,
    );
  }

  const { colors, shadows } = await import(pathToFileURL(themePath).href);
  assert.deepEqual(
    {
      canvas: colors.canvas,
      surface: colors.surface,
      border: colors.border,
      borderSubtle: colors.borderSubtle,
      text: colors.text,
      primary: colors.primary,
    },
    {
      canvas: '#EDF2F6',
      surface: '#FFFFFF',
      border: '#C9D5DF',
      borderSubtle: '#DCE5EC',
      text: '#142A3C',
      primary: '#173C5E',
    },
  );

  const relativeLuminance = (hex) => {
    const channels = [1, 3, 5].map((start) =>
      Number.parseInt(hex.slice(start, start + 2), 16) / 255,
    );
    const linear = channels.map((channel) =>
      channel <= 0.04045
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4,
    );
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  };
  const contrast = (foreground, background) => {
    const foregroundLuminance = relativeLuminance(foreground);
    const backgroundLuminance = relativeLuminance(background);
    const lighter = Math.max(foregroundLuminance, backgroundLuminance);
    const darker = Math.min(foregroundLuminance, backgroundLuminance);
    return (lighter + 0.05) / (darker + 0.05);
  };

  for (const [foreground, background] of [
    [colors.text, colors.surface],
    [colors.textSecondary, colors.canvas],
    [colors.textMuted, colors.canvas],
    [colors.textSecondary, colors.primarySoft],
    [colors.textMuted, colors.primarySoft],
    [colors.textMuted, colors.primarySofter],
    [colors.onPrimary, colors.primary],
    [colors.success, colors.successSoft],
    [colors.danger, colors.dangerSoft],
    [colors.warning, colors.warningSoft],
  ]) {
    assert.ok(
      contrast(foreground, background) >= 4.5,
      `${foreground} on ${background} must meet WCAG AA`,
    );
  }

  assert.ok(contrast(colors.borderInteractive, colors.surface) >= 3);
  assert.equal(shadows.floating.shadowOpacity, 0.16);
});

test('nested trip surfaces use a softer border than the outer card', async () => {
  const [tripCard, theme] = await Promise.all([
    readRepositoryFile(
      'apps/fleet-mobile/src/features/driver/components/TripCard.tsx',
    ),
    readRepositoryFile('apps/fleet-mobile/src/constants/theme.ts'),
  ]);

  const outerCardStart = tripCard.indexOf('card: {');
  const topRowStart = tripCard.indexOf('topRow: {', outerCardStart);
  const outerCardStyle = tripCard.slice(outerCardStart, topRowStart);

  assert.ok(outerCardStyle.includes('borderColor: colors.border'));
  assert.ok(
    (tripCard.match(/borderColor: colors\.borderSubtle/g) ?? []).length >= 5,
  );
  assert.ok(theme.includes("border: '#C9D5DF'"));
  assert.ok(theme.includes("borderSubtle: '#DCE5EC'"));
});

test('driver plan uses non-empty awaiting and completed sections with resource-style dividers', async () => {
  const source = await readRepositoryFile(
    'apps/fleet-mobile/src/features/driver/components/PlanList.tsx',
  );

  assert.ok(source.includes('getPlanTripSections(trips)'));
  assert.ok(source.includes("section.key === 'awaiting' ? 'Очікують виконання' : 'Завершені'"));
  assert.ok(source.includes('styles.sectionHeader'));
  assert.ok(source.includes('styles.sectionRule'));
  assert.ok(source.includes('sectionRule: { flex: 1, height: 1, backgroundColor: colors.divider }'));
  assert.equal(source.includes('sortedTrips'), false);
});

test('current trip number has a dedicated single-line row below the status badge', async () => {
  const tripCard = await readRepositoryFile(
    'apps/fleet-mobile/src/features/driver/components/TripCard.tsx',
  );
  const topRowStart = tripCard.indexOf('<View style={styles.topRow}>');
  const orderNumberStart = tripCard.indexOf(
    '<Text ellipsizeMode="tail" numberOfLines={1} style={styles.orderNumber}>',
  );
  const headerBeforeNumber = tripCard.slice(topRowStart, orderNumberStart);

  assert.ok(topRowStart >= 0);
  assert.ok(orderNumberStart > topRowStart);
  assert.ok(headerBeforeNumber.includes('styles.priorityPill'));
  assert.ok(headerBeforeNumber.includes('styles.statusPill'));
  assert.equal(headerBeforeNumber.includes('styles.priorityBlock'), false);
});

test('authentication uses the R.I.P Fleet brand while retaining the login subtitle', async () => {
  const [appConfig, brand, loadingScreen, loginScreen] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/app.json'),
    readRepositoryFile(
      'apps/fleet-mobile/src/features/auth/components/ProjectFleetBrand.tsx',
    ),
    readRepositoryFile(
      'apps/fleet-mobile/src/features/auth/components/AuthLoadingScreen.tsx',
    ),
    readRepositoryFile('apps/fleet-mobile/src/app/(auth)/login.tsx'),
  ]);

  assert.ok(appConfig.includes('"name": "R.I.P Fleet"'));
  assert.ok(appConfig.includes('"favicon": "./assets/images/favicon-rip.png"'));
  assert.ok(appConfig.includes('"icon": "./assets/images/icon.png"'));
  assert.ok(appConfig.includes('"backgroundColor": "#FFFFFF"'));
  assert.ok(
    appConfig.includes(
      '"foregroundImage": "./assets/images/android-icon-foreground.png"',
    ),
  );
  assert.ok(
    appConfig.includes(
      '"monochromeImage": "./assets/images/android-icon-monochrome.png"',
    ),
  );
  assert.equal(appConfig.includes('"icon": "./assets/expo.icon"'), false);
  assert.equal(appConfig.includes('"backgroundImage"'), false);
  assert.equal(brand.includes('<Text style={styles.title}>R.I.P Fleet</Text>'), false);
  assert.ok(brand.includes('assets/images/rip-brand.png'));
  assert.ok(loadingScreen.includes('R.I.P Fleet'));
  assert.ok(loginScreen.includes('subtitle="Увійдіть до робочого кабінету"'));
});

test('root navigator survives session resets for every role', async () => {
  const root = await readRepositoryFile('apps/fleet-mobile/src/app/_layout.tsx');
  const sessionLayout = root.slice(root.indexOf('function SessionScreenLayout'), root.indexOf('export default function RootLayout'));
  const navigator = root.slice(root.indexOf('export default function RootLayout'));
  assert.ok(navigator.includes('screenLayout={SessionScreenLayout}'));
  assert.ok(!sessionLayout.includes('<Stack'));
  for (const provider of ['InAppNotificationsProvider', 'OrdersProvider', 'FleetProvider', 'UserHistoryProvider', 'VehicleHistoryProvider']) {
    assert.ok(sessionLayout.includes(`<${provider}`));
    assert.ok(!navigator.includes(`<${provider}`));
  }
});
