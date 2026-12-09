import { orderOperationLabels, orderOperationOptions } from '@project-fleet/shared';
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
  assert.ok(screen.includes('orderSectionHeader: {\n    marginTop: 18,\n    marginBottom: 9,'));
  assert.ok(screen.includes('marginBottom: 11'));
  assert.equal(screen.includes('resultHint: {\n    marginBottom:'), false);
  assert.ok(screen.includes('filter !== "all" && styles.resultHintWithoutSection'));
  assert.ok(screen.includes('resultHintWithoutSection: { marginBottom: 18 }'));
  assert.equal(screen.includes('scrollToLocation'), false);
  assert.ok(screen.includes('selectedArchive.items.length === 0'));
  assert.ok(screen.includes('loading || archiveInitialLoading'));
  assert.ok(screen.includes('error || archiveInitialError'));
  assert.equal(screen.includes('loading || archiveLoading'), false);
  assert.ok(services.includes('ordersService: new HttpOrdersService(authenticatedApiTransport)'));
});

test('shared admin and dispatcher orders filters animate horizontally without remounting during archive loads', async () => {
  const screen = await read('apps/fleet-mobile/src/features/dispatcher/DispatcherScreen.tsx');
  assert.ok(screen.includes('getFilterScrollOffset(chipX, viewportWidth, contentWidth, offset)'));
  assert.ok(screen.includes('scrollTo({ animated: true, x: target, y: 0 })'));
  assert.ok(screen.includes('if (target !== null)'));
  assert.ok(screen.includes('filterScrollMetrics.current.contentWidth = width'));
  assert.ok(screen.includes('filterScrollMetrics.current.offset = event.nativeEvent.contentOffset.x'));
  assert.ok(screen.includes('filterLayouts.current[item.key] = event.nativeEvent.layout.x'));
  assert.equal(screen.includes('key={filter}'), false);
  const header = screen.slice(screen.indexOf('const listHeader = ('), screen.indexOf('const listHeader = (') + 7000);
  assert.ok(header.indexOf('ref={filtersScrollRef}') >= 0);
  assert.ok(header.indexOf('ref={filtersScrollRef}') < header.indexOf('{loading || archiveInitialLoading ? ('));
});

test('dispatcher loads create form code with its workspace like admin, without idle APIs or deferred navigation', async () => {
  const [screen, admin, route, form] = await Promise.all([
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherScreen.tsx'),
    read('apps/fleet-mobile/src/features/admin/AdminScreen.tsx'),
    read('apps/fleet-mobile/src/app/(app)/dispatcher/orders/create.tsx'),
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderEditScreen.tsx'),
  ]);
  assert.ok(admin.includes("import { AdminCreateUserScreen } from './AdminCreateUserScreen'"));
  assert.ok(admin.includes("import { AdminCreateVehicleScreen } from './AdminCreateVehicleScreen'"));
  assert.ok(screen.includes('import "./DispatcherOrderEditScreen";'));
  assert.equal(/requestIdleCallback|cancelIdleCallback|router\.prefetch|import\("\.\/DispatcherOrderEditScreen"\)/.test(screen), false);
  const navigation = screen.slice(screen.indexOf('const openCreateOrder ='), screen.indexOf('const openOrderDetails ='));
  assert.ok(navigation.includes('router.push("/(app)/dispatcher/orders/create")'));
  assert.equal(/await|setTimeout|requestAnimationFrame/.test(navigation), false);
  assert.ok(route.includes('<DispatcherOrderCreateScreen />'));
  assert.equal(screen.includes('<DispatcherOrderCreateScreen'), false);
  // New forms still initialize at actual route mount, not workspace load.
  assert.ok(form.includes('useState<Form | null>(() => creating ? createEmptyForm() : null)'));
});

test('dispatcher account tab shows dispatcher data and confirms sign out', async () => {
  const [screen, accountPage] = await Promise.all([
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherScreen.tsx'),
    read('apps/fleet-mobile/src/components/WorkspaceAccountPage.tsx'),
  ]);

  assert.equal(screen.includes('AccountPlaceholder'), false);
  assert.ok(screen.includes('<DispatcherAccountPage'));
  assert.ok(screen.includes('useAuth()'));
  assert.ok(screen.includes('<WorkspaceAccountPage'));
  assert.ok(screen.includes('roleLabel="Диспетчер"'));
  assert.ok(screen.includes('Особиста інформація диспетчера'));
  assert.ok(accountPage.includes('getAuthUserDisplayName(user)'));
  assert.ok(accountPage.includes('Контактні дані'));
  assert.ok(accountPage.includes('<InAppSoundSettingsCard />'));
  assert.ok(accountPage.includes('Вийти з акаунта'));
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
    /let updatedOrder: OrderDetail;[\s\S]*?updatedOrder = await updateOrder\(order!\.id, input\);[\s\S]*?leaveScreen\(returnToParent\);/,
  );
  assert.ok(orders.includes('expectedVersion'));
  assert.ok(orders.includes('updateOrder'));
});

test('management order details share attention, operational and financial projections', async () => {
  const detail = await read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderDetailScreen.tsx');

  assert.ok(detail.includes('<LogistAttentionNotice order={order} />'));
  assert.ok(detail.includes('<LogistOperationalContext order={order} />'));
  assert.ok(detail.includes('financialView'));
  assert.ok(detail.includes('order.financialPlan'));
  assert.ok(detail.includes('formatExecutionInterval(order.scheduledAt, order.scheduledEndAt)'));
  assert.equal(detail.includes('useFleet'), false);
  assert.ok(detail.includes('logistView={mode === "logist"}'));
});

test('driver refusal identity stays inside the existing attention surfaces', async () => {
  const [detail, response, attentionModel] = await Promise.all([
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderDetailScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/LogistUrgentResponseScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/logistAttentionModel.ts'),
  ]);

  assert.ok(detail.includes('Борт: {rejectedVehicleLabel}'));
  assert.ok(detail.includes('Відмовився: {presentation.driverName}'));
  assert.ok(response.includes('rejectionCard'));
  assert.ok(response.includes('displayedRejectedVehicleModel'));
  assert.ok(response.includes('rejectedDriverName'));
  assert.ok(response.includes('rejectionRowIcon'));
  assert.ok(response.includes('vehicleClassDisplayLabels'));
  assert.ok(response.includes('find(isVehicleName)'));
  assert.equal(response.includes('serviceClassLabels'), false);
  assert.ok(response.includes('previousBoard'));
  assert.ok(response.includes('previousDriver'));
  assert.equal(response.includes('Причина: {responsePresentation.driverRejectionReasonLabel}'), false);
  assert.ok(response.includes('Коментар водія: {responsePresentation.driverComment}'));
  assert.equal(response.includes('refusalCard'), false);
  assert.equal(response.includes('refusalMeta'), false);
  assert.ok(attentionModel.includes('urgentResponseIdentityCodes'));
  assert.ok(attentionModel.includes("'driver_confirmation_timeout'"));
  assert.ok(attentionModel.includes("'resource_unavailable'"));
  assert.ok(attentionModel.includes("reason.code === 'driver_rejected'"));
  assert.ok(attentionModel.includes("getDetailString(reason, 'driverName')"));
});

test('management detail renders driver rejection and unavailable board as dedicated attention layouts', async () => {
  const detail = await read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderDetailScreen.tsx');
  const rejectionBranch = detail.slice(
    detail.indexOf('if (rejection)'),
    detail.indexOf('if (resourceUnavailable)'),
  );
  const unavailableBranch = detail.slice(
    detail.indexOf('if (resourceUnavailable)'),
    detail.indexOf('const changedFieldsText = getAttentionChangedFieldsText(reason);'),
  );

  assert.ok(detail.includes('previousAssignmentIndex'));
  assert.ok(detail.includes('previousAssignmentItem'));
  assert.ok(detail.includes('orderedPresentations'));
  assert.ok(detail.includes('DriverRejectionNoticeContent'));
  assert.ok(detail.includes('ResourceUnavailableNoticeContent'));
  assert.ok(detail.includes('presentation.urgentDriverRejection'));
  assert.ok(detail.includes('presentation.resourceUnavailable'));
  assert.ok(detail.includes('previousAssignmentItem ? null'));
  assert.ok(detail.includes('showTrailingDivider={index < orderedPresentations.length - 1}'));
  assert.ok(detail.includes('showTrailingDivider ? <View style={styles.attentionRejectionNoticeDivider} /> : null'));
  assert.ok(detail.includes('Попереднє призначення'));
  assert.ok(detail.includes('label="Борт"'));
  assert.ok(detail.includes('value={rejection.vehicle.name ?? "Не вказано"}'));
  assert.ok(detail.includes('label="Водій"'));
  assert.ok(detail.includes('value={rejection.driverName ?? "Не вказано"}'));
  assert.ok(detail.includes('Причина відмови:'));
  assert.ok(detail.includes('Причина несправності:'));
  assert.ok(detail.includes('resourceUnavailable.breakdownReason ?'));
  assert.ok(detail.includes('value={resourceUnavailable.vehicle.name ?? "Не вказано"}'));
  assert.ok(detail.includes('value={resourceUnavailable.driverName}'));
  assert.ok(detail.includes('attentionRejectionNoticeReasonValue'));
  assert.ok(detail.includes('fontSize: 12, fontWeight: "600", lineHeight: 17'));
  assert.ok(detail.includes('fontSize: 14, fontWeight: "800", lineHeight: 18'));
  assert.equal(rejectionBranch.includes('directions_car'), false);
  assert.equal(rejectionBranch.includes('person.crop.circle'), false);
  assert.equal(rejectionBranch.includes('comment'), false);
  assert.equal(rejectionBranch.includes('rejectedVehicleLabel'), false);
  assert.equal(rejectionBranch.includes('presentation.driverName'), false);
  assert.equal(unavailableBranch.includes('directions_car'), false);
  assert.equal(unavailableBranch.includes('person.crop.circle'), false);
  assert.equal(detail.includes('serviceClassLabel'), false);
});

test('management details and history have role-safe direct-route back fallbacks', async () => {
  const [detail, history, edit, adminRoutes] = await Promise.all([
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderDetailScreen.tsx'),
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderHistoryScreen.tsx'),
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderEditScreen.tsx'),
    read('apps/fleet-mobile/src/features/admin/AdminRouteScreens.tsx'),
  ]);

  assert.ok(detail.includes('router.canGoBack()'));
  assert.ok(detail.includes('getWorkspaceRootHref(mode)'));
  assert.ok(history.includes('getOrderHistoryBackHref(mode, id)'));
  assert.ok(edit.includes('getDispatcherOrderEditFallbackHref'));
  assert.ok(adminRoutes.includes('function useAdminRouteBack(fallbackHref'));
  assert.ok(adminRoutes.includes('userId,\n    undefined,\n    rootFallbackHref'));
  assert.ok(adminRoutes.includes("workspace === 'logist'"));
  assert.ok(adminRoutes.includes('`/(app)/logist/resources/${nextVehicleId}`'));
});

test('orders provider refreshes the shared projection after returning to foreground', async () => {
  const provider = await read('apps/fleet-mobile/src/state/OrdersProvider.tsx');

  assert.ok(provider.includes("AppState.addEventListener('change'"));
  assert.ok(provider.includes("void store.refresh('silent')"));
  assert.ok(provider.includes('currentUser'));
  assert.ok(provider.includes('LOGIST_FOREGROUND_POLLING_INTERVAL_MS = 2_000'));
  assert.ok(provider.includes('DISPATCHER_FOREGROUND_POLLING_INTERVAL_MS = 2_000'));
  assert.ok(provider.includes("currentUser?.role === 'logist'"));
  assert.ok(provider.includes("currentUser?.role === 'dispatcher'"));
  assert.ok(provider.includes('new OrderDetailRefreshQueue((orderId) => store.getOrder(orderId))'));
  assert.ok(provider.includes('hasOrderListProjectionChanged(previousOrder, order)'));
  assert.ok(provider.includes('detailRefreshQueueRef.current?.enqueue(order.id)'));
  assert.ok(provider.includes('getOrderPollingDelay(intervalMs, consecutiveFailures)'));
  assert.equal(provider.includes("currentUser.role === 'dispatcher'\n          ? openOrders"), false);
  assert.equal(provider.includes('dispatcher backend currently keeps its list projection stale'), false);
  assert.ok(provider.includes('setInterval(synchronizeManagementOrders, 1_000)'));
  assert.ok(provider.includes('!isAppForeground'));
});

test('driver trip surfaces keep the shared operational interval without financial fields', async () => {
  const [tripCard, tripDetails] = await Promise.all([
    read('apps/fleet-mobile/src/features/driver/components/TripCard.tsx'),
    read('apps/fleet-mobile/src/features/driver/components/TripDetailsModal.tsx'),
  ]);

  for (const source of [tripCard, tripDetails]) {
    assert.ok(source.includes('trip.scheduledEndAt'));
    assert.equal(source.includes('financialPlan'), false);
    assert.equal(source.includes('plannedExecutorPayment'), false);
    assert.equal(source.includes('companyRemainder'), false);
  }
});

test('driver trip surfaces show service class instead of the removed size field', async () => {
  const [tripCard, tripDetails, urgentModal] = await Promise.all([
    read('apps/fleet-mobile/src/features/driver/components/TripCard.tsx'),
    read('apps/fleet-mobile/src/features/driver/components/TripDetailsModal.tsx'),
    read('apps/fleet-mobile/src/features/driver/components/UrgentTripModal.tsx'),
  ]);

  for (const source of [tripCard, tripDetails, urgentModal]) {
    assert.ok(source.includes('Статус'));
    assert.ok(source.includes("trip.serviceClass === 'vip'"));
    assert.equal(source.includes('Габарит'), false);
    assert.equal(source.includes('trip.size'), false);
  }
});

test('dispatcher attention cards reserve a real date column instead of overlaying it on badges', async () => {
  const screen = await read('apps/fleet-mobile/src/features/dispatcher/DispatcherScreen.tsx');

  assert.ok(screen.includes('flexDirection: "row"'));
  assert.ok(screen.includes('justifyContent: "space-between"'));
  assert.ok(screen.includes('minWidth: 92'));
  assert.equal(screen.includes('position: "absolute"'), false);
  assert.ok(screen.includes('numberOfLines={1} style={styles.orderDate}'));
  assert.ok(screen.includes('marginRight: 0'));
});

test('dispatcher and admin cards keep filters with the order number and overdue below time', async () => {
  const screen = await read('apps/fleet-mobile/src/features/dispatcher/DispatcherScreen.tsx');

  assert.ok(screen.includes('<View style={styles.orderIdentity}>'));
  assert.match(screen, /orderIdentity[\s\S]*?orderNumber[\s\S]*?badgesRow/);
  assert.match(screen, /formatTime\(order\.scheduledAt\)[\s\S]*?overdueLabel/);
  assert.ok(screen.includes('overdueLabel:'));
  assert.ok(screen.includes('marginTop: 6'));
});

test('logist attention cards keep full reason only in accessibility and reserve date space', async () => {
  const screen = await read('apps/fleet-mobile/src/features/logist/LogistQueuePage.tsx');

  assert.ok(screen.includes('getAttentionPresentation(attention.attentionReason).shortLabel'));
  assert.ok(screen.includes('getAttentionPresentation(attention.attentionReason).description'));
  assert.ok(screen.includes('accessibilityLabel={`${order.orderNumber}, ${tone === \'attention\''));
  assert.ok(screen.includes('flexShrink: 0, minWidth: 84'));
  assert.ok(screen.includes('numberOfLines={1} style={styles.scheduleDate}'));
  assert.ok(screen.includes('numberOfLines={1}\n            style={['));
});

test('dispatcher and admin order cards reuse logist attention badges', async () => {
  const [screen, admin, presentation, queueModel] = await Promise.all([
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherScreen.tsx'),
    read('apps/fleet-mobile/src/features/admin/AdminScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/logistAttentionModel.ts'),
    read('apps/fleet-mobile/src/features/logist/logistQueueModel.ts'),
  ]);

  assert.ok(admin.includes('<DispatcherOrdersList'));
  assert.ok(screen.includes('getQueueAttentionReason(order)'));
  assert.ok(screen.includes('getAttentionPresentation(attentionReason)'));
  assert.match(
    screen,
    /<Badge[\s\S]*?label=\{attentionPresentation\.shortLabel\}[\s\S]*?tone="attention"[\s\S]*?\/>/,
  );
  assert.ok(presentation.includes("pickup_overdue: 'Подача минула'"));
  assert.ok(presentation.includes("driver_rejected: 'Водій відмовив'"));
  assert.ok(queueModel.includes('getLogistQueueAttentionReason'));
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
  assert.ok(historyScreen.includes('ordersService.listOrderHistoryPage(id, { limit: 50, signal: historyRequest.signal })'));
  assert.ok(historyScreen.includes('cursor,'));
  assert.ok(historyScreen.includes('onEndReached={() => void loadMore()}'));
  assert.ok(historyScreen.includes('onEndReachedThreshold={0.45}'));
  assert.ok(historyScreen.includes('historyRequest.abort()'));
  assert.ok(historyScreen.includes('signal: historyRequest.signal'));
  assert.ok(historyScreen.includes('const cachedOrder = detailsByIdRef.current[id]'));
  assert.ok(historyScreen.includes('<FlatList'));
  assert.ok(historyScreen.includes('initialNumToRender={10}'));
  assert.ok(historyScreen.includes('removeClippedSubviews'));
  assert.equal(historyScreen.includes('<ScrollView'), false);
  assert.ok(historyScreen.includes('accessibilityLabel="Назад"'));
  assert.ok(historyScreen.includes('Усі зміни зберігаються в системі'));
  assert.ok(historyScreen.includes('getVisibleOrderHistoryChanges(entry)'));
  assert.ok(historyScreen.includes('valueSecondaryText'));
  assert.ok(historyScreen.includes('vehicleLabels'));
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

test('order history never waits for the unrelated vehicle directory', async () => {
  const historyScreen = await read(
    'apps/fleet-mobile/src/features/dispatcher/DispatcherOrderHistoryScreen.tsx',
  );

  assert.ok(historyScreen.includes('const { config, ordersService } = useAppServices()'));
  assert.ok(historyScreen.includes('getOrder(id)'));
  assert.ok(historyScreen.includes('ordersService.listOrderHistoryPage(id, { limit: 50, signal: historyRequest.signal })'));
  assert.ok(historyScreen.includes('ordersService.listOrderHistoryPage(id, {'));
  assert.equal(historyScreen.includes('adminVehiclesService'), false);
  assert.equal(historyScreen.includes('listVehicles()'), false);
  assert.equal(historyScreen.includes('getVehicle(vehicleId)'), false);
});

test('order history renders a board reassignment with both board values', async () => {
  const [historyModel, historyVisibility, httpOrders, mockOrders, orders] = await Promise.all([
    read('apps/fleet-mobile/src/features/dispatcher/dispatcherOrderHistoryModel.ts'),
    read('apps/fleet-mobile/src/features/dispatcher/orderHistoryVisibilityModel.ts'),
    read('apps/fleet-mobile/src/services/orders/httpOrdersService.ts'),
    read('apps/fleet-mobile/src/services/orders/mockOrdersService.ts'),
    read('apps/fleet-mobile/src/services/orders/ordersModel.ts'),
  ]);

  assert.ok(orders.includes("| 'assignedVehicle'"));
  assert.ok(httpOrders.includes("'assignedVehicle'"));
  assert.ok(httpOrders.includes("'assignmentStatus'"));
  assert.ok(mockOrders.includes("field: 'assignedVehicle'"));
  assert.ok(historyModel.includes("assignedVehicle: 'Борт'"));
  assert.ok(historyVisibility.includes('Борт перепризначено'));
  assert.ok(historyModel.includes("assignmentStatusLabels"));
});

test('order history renders precise driver trip stages from the HTTP audit', async () => {
  const [historyModel, historyVisibility, httpOrders, orders] = await Promise.all([
    read('apps/fleet-mobile/src/features/dispatcher/dispatcherOrderHistoryModel.ts'),
    read('apps/fleet-mobile/src/features/dispatcher/orderHistoryVisibilityModel.ts'),
    read('apps/fleet-mobile/src/services/orders/httpOrdersService.ts'),
    read('apps/fleet-mobile/src/services/orders/ordersModel.ts'),
  ]);

  assert.ok(orders.includes("| 'trip_stage_changed'"));
  assert.ok(orders.includes("| 'tripStage'"));
  assert.ok(httpOrders.includes("value === 'trip_stage_changed'"));
  assert.ok(httpOrders.includes("'tripStage'"));
  assert.ok(historyModel.includes("tripStage: 'Статус рейсу'"));
  assert.ok(historyModel.includes("assigned: 'Очікує виїзду'"));
  assert.ok(historyModel.includes("departed_to_pickup: 'Прямує на подачу'"));
  assert.ok(historyModel.includes("arrived_pickup: 'На місці подачі'"));
  assert.ok(historyModel.includes("change?.after === 'departed_to_pickup'"));
  assert.ok(historyVisibility.includes("entry.type === 'trip_stage_changed'"));
  assert.ok(historyVisibility.includes("'Статус рейсу змінено'"));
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

  assert.ok(presentation.includes('orderOperationLabels as operationLabels'));
  assert.deepEqual(orderOperationOptions.map(({ name }) => name), [
    'Доставка товару', 'Перевезення до моргу',
    'Забір з дому на кремацію', 'Забір з моргу на кремацію',
    'Забір з дому на кладовище', 'Забір з моргу на кладовище',
  ]);
  assert.equal(orderOperationLabels.mortuary_pickup, 'Забір у морг');
  assert.equal(orderOperationLabels.home_carry_out, 'Винос з дому');
});
