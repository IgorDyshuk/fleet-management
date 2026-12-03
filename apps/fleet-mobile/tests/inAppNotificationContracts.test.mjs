import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(testDirectory, '../../..');
const readRepositoryFile = (path) => readFile(join(repositoryRoot, path), 'utf8');

test('foreground notification provider is global and driver snapshots publish only remote events', async () => {
  const [rootLayout, fleetProvider, banner, provider, notificationSound, soundProvider] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/app/_layout.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/state/FleetProvider.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/components/FleetErrorNotification.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/state/InAppNotificationsProvider.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/state/InAppNotificationSound.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/state/InAppSoundProvider.tsx'),
  ]);

  assert.ok(rootLayout.includes('<InAppNotificationsProvider>'));
  assert.ok(rootLayout.includes('<InAppSoundProvider>'));
  assert.ok(rootLayout.includes('<FleetErrorNotification />'));
  assert.ok(fleetProvider.includes('getDriverInAppNotifications('));
  assert.ok(fleetProvider.includes('getNextDriverTripReminderDelay('));
  assert.ok(fleetProvider.includes('AppState.addEventListener'));
  assert.ok(fleetProvider.includes('reminderBaselineDriverIdRef'));
  assert.ok(fleetProvider.includes('publishDue: needsBaselineReminder'));
  assert.ok(fleetProvider.includes('synchronizePlannedTripReminders({ publishDue: true })'));
  assert.ok(fleetProvider.includes('localMutationInFlightRef.current = true'));
  assert.equal(
    [...fleetProvider.matchAll(/const announce = !localMutationInFlightRef\.current/g)].length,
    2,
  );
  assert.ok(banner.includes('useInAppNotifications()'));
  assert.ok(banner.includes('router.push(notification.target.href as never)'));
  assert.ok(provider.includes('<InAppNotificationSound notificationId={activeNotification?.id ?? null} />'));
  assert.ok(notificationSound.includes("require('../../assets/sounds/in-app-notification-alert.wav')"));
  assert.ok(notificationSound.includes('useAudioPlayerStatus(player)'));
  assert.ok(notificationSound.includes('!isPlayerLoaded'));
  assert.ok(notificationSound.includes('handledNotificationIdRef.current === notificationId'));
  assert.ok(notificationSound.includes("appState === 'active'"));
  assert.ok(notificationSound.includes('playsInSilentMode: false'));
  assert.ok(notificationSound.includes('shouldPlayInBackground: false'));
  assert.ok(notificationSound.includes("interruptionMode: 'duckOthers'"));
  assert.ok(notificationSound.includes('if (!soundEnabled || !isAppActive(appState))'));
  assert.ok(
    notificationSound.indexOf('await setAudioModeAsync')
      < notificationSound.indexOf('await player.seekTo(0)'),
  );
  assert.ok(notificationSound.includes('if (cancelled) return;'));
  assert.ok(soundProvider.includes('loadInAppSoundPreference()'));
  assert.ok(soundProvider.includes('saveInAppSoundPreference(enabled)'));
});

test('every role exposes the persistent in-app sound switch in account settings', async () => {
  const [rootLayout, accountPage, adminAccount, driverScreen, settingsCard, preference] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/app/_layout.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/components/WorkspaceAccountPage.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminAccountScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/driver/DriverScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/components/InAppSoundSettingsCard.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/services/audio/inAppSoundPreference.ts'),
  ]);

  const navigator = rootLayout.slice(rootLayout.indexOf('export default function RootLayout'));
  assert.ok(navigator.indexOf('<InAppSoundProvider>') < navigator.indexOf('<Stack'));
  assert.ok(navigator.includes('screenLayout={SessionScreenLayout}'));
  assert.ok(accountPage.includes('<InAppSoundSettingsCard />'));
  assert.ok(adminAccount.includes('<WorkspaceAccountPage'));
  assert.ok(driverScreen.includes('<InAppSoundSettingsCard />'));
  assert.ok(settingsCard.includes('<Switch'));
  assert.ok(settingsCard.includes('Звуки у застосунку'));
  assert.ok(settingsCard.includes('onValueChange={setSoundEnabled}'));
  assert.ok(preference.includes("'fleet.in-app-sound.enabled.v1'"));
  assert.ok(preference.includes("enabled ? 'enabled' : 'disabled'"));
});

test('push delivery is global, restores REST state, and keeps foreground OS banners suppressed', async () => {
  const [rootLayout, pushProvider, packageJson] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/app/_layout.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/state/PushNotificationsProvider.tsx'),
    readRepositoryFile('apps/fleet-mobile/package.json'),
  ]);

  assert.ok(rootLayout.includes('<PushNotificationsProvider>'));
  assert.ok(packageJson.includes('"expo-notifications"'));
  assert.ok(pushProvider.includes('Notifications.getExpoPushTokenAsync'));
  assert.ok(pushProvider.includes('readPushEventData(notification.request.content.data)'));
  assert.ok(pushProvider.includes('await reloadSilently()'));
  assert.ok(pushProvider.includes('const order = await getOrder(orderId)'));
  assert.ok(pushProvider.includes('notification.request.content.body'));
  assert.ok(pushProvider.includes('await refreshFleet()'));
  assert.ok(pushProvider.includes("event.notification?.kind === 'order_cancelled'"));
  assert.ok(pushProvider.includes('driverOrderNumbersById'));
  assert.ok(pushProvider.includes('Notifications.addNotificationResponseReceivedListener'));
  assert.ok(pushProvider.includes('shouldShowBanner: false'));
  assert.ok(pushProvider.includes("const ANDROID_NOTIFICATION_CHANNEL_ID = 'fleet'"));
  assert.ok(pushProvider.includes("!migrationCompleted && existingChannel?.sound === 'custom'"));
  assert.ok(pushProvider.includes('Notifications.deleteNotificationChannelAsync'));
  assert.ok(pushProvider.includes('Notifications.getNotificationChannelAsync'));
  assert.ok(pushProvider.includes('hasCompletedAndroidChannelMigration'));
  assert.ok(pushProvider.includes('completeAndroidChannelMigration'));
  assert.equal(/^\s*sound:\s*'default'/m.test(pushProvider), false);
});

test('system push permission is explicit, persists defer, and safely restores a tap after login', async () => {
  const [appConfig, provider, preferences, pendingStorage, settingsCard] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/app.json'),
    readRepositoryFile('apps/fleet-mobile/src/state/PushNotificationsProvider.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/services/push/pushNotificationPreferences.ts'),
    readRepositoryFile('apps/fleet-mobile/src/services/push/pendingPushEventStorage.ts'),
    readRepositoryFile('apps/fleet-mobile/src/components/PushNotificationSettingsCard.tsx'),
  ]);

  assert.ok(appConfig.includes('"defaultChannel": "fleet"'));
  assert.ok(provider.includes('Увімкнути робочі сповіщення?'));
  assert.ok(provider.includes('deferPushNotificationPermission'));
  assert.ok(provider.includes('Notifications.requestPermissionsAsync'));
  assert.ok(provider.includes('savePendingPushEvent(event, currentUser?.id ?? null)'));
  assert.ok(provider.includes('loadPendingPushEvent(currentUser.id)'));
  assert.ok(provider.includes('safeRootForRole'));
  assert.ok(provider.includes('Linking.openSettings'));
  assert.ok(preferences.includes("'deferred'"));
  assert.ok(preferences.includes("'fleet.push-notifications.android-channel-migration.v1'"));
  assert.ok(preferences.includes("=== 'completed'"));
  assert.ok(pendingStorage.includes('readPendingPushEvent(JSON.parse(raw), userId)'));
  assert.ok(pendingStorage.includes('SecureStore.setItemAsync'));
  assert.ok(settingsCard.includes('Відкрити налаштування'));
});

test('driver banner navigation opens the targeted trip details without changing urgent modal ownership', async () => {
  const [driverScreen, notificationModel] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/driver/DriverScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/driver/driverInAppNotifications.ts'),
  ]);

  assert.ok(driverScreen.includes('useLocalSearchParams'));
  assert.ok(driverScreen.includes('setTripToInspect(notificationTrip)'));
  assert.ok(driverScreen.includes('setActiveTab(notificationTab)'));
  assert.ok(notificationModel.includes("driverTarget(id, 'shift')"));
  assert.ok(notificationModel.includes("nextTrip.priority === 'planned'"));
  assert.ok(notificationModel.includes("nextTrip.status === 'assigned'"));
  assert.ok(notificationModel.includes("'pending_driver'"));
  assert.equal(notificationModel.includes('Новий терміновий рейс'), false);
});

test('logist notifications observe external order updates and suppress local commands', async () => {
  const [ordersProvider, notificationModel] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/state/OrdersProvider.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/logist/logistInAppNotifications.ts'),
  ]);

  assert.ok(ordersProvider.includes('getLogistInAppNotifications('));
  assert.ok(ordersProvider.includes('!store.isLocalMutationInFlight'));
  assert.ok(ordersProvider.includes('store.runLocalMutation('));
  assert.ok(ordersProvider.includes('suppressUrgentResponseForOrderId: waitingOrderId'));
  assert.ok(ordersProvider.includes('void store.ensureLoaded()'));
  assert.ok(ordersProvider.includes('store.timeoutPendingUrgentAssignment(order.id'));
  assert.ok(ordersProvider.includes('external-event notification is emitted on every non-waiting screen'));
  assert.ok(ordersProvider.includes('new OrderDetailRefreshQueue((orderId) => store.getOrder(orderId))'));
  assert.ok(ordersProvider.includes('compatibility fallback for list transitions'));
  assert.ok(ordersProvider.includes('detailRefreshQueueRef.current?.enqueue(order.id)'));
  assert.ok(ordersProvider.includes('hasOrderListProjectionChanged(previousOrder, order)'));
  assert.equal(ordersProvider.includes('const canonicalOrders ='), false);
  assert.ok(notificationModel.includes("reason.code === 'resource_unavailable'"));
  assert.ok(notificationModel.includes('resourceIncidents'));
  assert.ok(ordersProvider.includes('IN_APP_NOTIFICATION_BATCH_MS'));
  assert.ok(ordersProvider.includes('notificationBaselineRef'));
});

test('dispatcher notifications are derived from external order projections instead of a second push banner', async () => {
  const [ordersProvider, notificationModel, pushProvider] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/state/OrdersProvider.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/dispatcher/dispatcherInAppNotifications.ts'),
    readRepositoryFile('apps/fleet-mobile/src/state/PushNotificationsProvider.tsx'),
  ]);

  assert.ok(ordersProvider.includes('getDispatcherInAppNotifications('));
  assert.ok(ordersProvider.includes('!store.isLocalMutationInFlight'));
  assert.ok(notificationModel.includes("case 'driver_rejected'"));
  assert.ok(notificationModel.includes("case 'pickup_overdue'"));
  assert.ok(notificationModel.includes("order.status === 'completed'"));
  assert.equal(pushProvider.includes("currentUser.role === 'dispatcher' || currentUser.role === 'admin'"), false);
});

test('admin foreground delivery permits only the approved aggregate breakdown alert', async () => {
  const [pushProvider, presentation] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/state/PushNotificationsProvider.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/services/push/pushEventPresentation.ts'),
  ]);

  assert.ok(pushProvider.includes('presentsAggregateBreakdown'));
  assert.ok(pushProvider.includes("currentUser.role === 'dispatcher'"));
  assert.ok(presentation.includes("role === 'admin'"));
  assert.ok(presentation.includes("'vehicle_breakdown_affected_orders'"));
  assert.ok(presentation.includes('affectedOrders'));
});

test('zero-order vehicle breakdown fallback runs globally for active admin and logist sessions', async () => {
  const [rootLayout, provider, model] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/app/_layout.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/state/VehicleBreakdownNotificationsProvider.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/fleet/vehicleBreakdownInAppNotifications.ts'),
  ]);

  assert.ok(rootLayout.includes('<VehicleBreakdownNotificationsProvider>'));
  assert.ok(provider.includes("currentUser?.role !== 'admin' && currentUser?.role !== 'logist'"));
  assert.ok(provider.includes("vehiclesService.listVehicles({ status: 'all' })"));
  assert.ok(provider.includes('FOREGROUND_HTTP_FALLBACK_INTERVAL_MS'));
  assert.ok(provider.includes('requestInFlight'));
  assert.ok(provider.includes('ensureOrdersLoaded'));
  assert.ok(provider.includes('hasOrdersBaseline = lastSuccessfulSyncAt !== null'));
  assert.ok(provider.includes('|| !hasOrdersBaseline'));
  assert.ok(!provider.includes('ordersStatus'));
  assert.ok(provider.includes('recentlyAssignedOrdersRef'));
  assert.ok(provider.includes('RELEASED_ASSIGNMENT_MEMORY_MS'));
  assert.ok(model.includes("previous.status !== 'maintenance'"));
  assert.ok(model.includes('affectedOrdersByVehicle.get(vehicle.id)'));
  assert.ok(model.includes('logist/resources/${vehicle.id}'));
});

test('breakdown candidates are collapsed before the notification queue displays them', async () => {
  const [provider, notificationType] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/state/InAppNotificationsProvider.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/state/inAppNotificationQueue.ts'),
  ]);

  assert.ok(notificationType.includes('affectedOrderCount'));
  assert.ok(notificationType.includes('affectedOrderIds'));
  assert.ok(notificationType.includes('authoritative'));
  assert.ok(provider.includes('AGGREGATED_INCIDENT_SETTLE_MS'));
  assert.ok(provider.includes('pendingAggregationsRef'));
  assert.ok(provider.includes('aggregation.affectedOrderCount'));
  assert.ok(provider.includes('DELIVERED_INCIDENT_SUPPRESSION_MS'));
  assert.ok(provider.includes('SECONDARY_NOTIFICATION_SETTLE_MS'));
  assert.ok(provider.includes('pendingSecondaryNotificationsRef'));
  assert.ok(provider.includes('reserveAuthoritativeAggregation'));
  assert.ok(provider.includes('reservedAuthoritativeOrderIdsRef'));
});

test('resume baseline and push tap guard actual producers before their REST fallback can publish', async () => {
  const [provider, orders, fleet, vehicles, push] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/state/InAppNotificationsProvider.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/state/OrdersProvider.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/state/FleetProvider.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/state/VehicleBreakdownNotificationsProvider.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/state/PushNotificationsProvider.tsx'),
  ]);
  assert.ok(provider.includes('presentationLifecycle.suspend()'));
  assert.ok(provider.includes('queueRef.current.clearPresentation()'));
  assert.ok(provider.includes('clearTimeout(pending.timer)'));
  assert.ok(orders.includes("presentationLifecycle.register('orders'"));
  assert.ok(orders.includes('notificationGenerationRef.current !== presentationLifecycle.generation'));
  assert.ok(fleet.includes("presentationLifecycle.register('fleet'"));
  assert.ok(fleet.includes('consumeNotification(notification.id)'));
  assert.ok(vehicles.includes("presentationLifecycle.register('vehicles'"));
  assert.ok(push.includes('presentationLifecycle.runSilently(() => resync(event))'));
  assert.ok(push.includes('Notifications.getPresentedNotificationsAsync()'));
  assert.ok(push.includes('Notifications.getLastNotificationResponse()'));
  assert.ok(push.includes('Notifications.clearLastNotificationResponse()'));
  assert.ok(push.includes('presentationLifecycle.waitUntilReady()'));
  assert.ok(push.includes("rememberEvent(`response:${event.eventId}`)"));
  assert.ok(push.includes("rememberEvent(`received:${event.eventId}`)"));
});
