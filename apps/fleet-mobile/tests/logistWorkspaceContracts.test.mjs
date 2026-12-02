import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(testDirectory, '../../..');
const read = (path) => readFile(join(repositoryRoot, path), 'utf8');

test('logist workspace opens with a service-driven queue and keeps all agreed tabs', async () => {
  const [rawScreen, queuePage, queueHook] = await Promise.all([
    read('apps/fleet-mobile/src/features/logist/LogistScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/LogistQueuePage.tsx'),
    read('apps/fleet-mobile/src/features/logist/useLogistQueue.ts'),
  ]);
  const screen = rawScreen.replaceAll('"', "'");

  assert.ok(screen.includes('useAnimatedRef<Animated.ScrollView>()'));
  assert.ok(screen.includes('pagingEnabled'));
  assert.ok(screen.includes('directionalLockEnabled'));
  assert.ok(screen.includes('alwaysBounceVertical={false}'));
  assert.ok(screen.includes('onMomentumScrollEnd={handlePagerMomentumEnd}'));
  assert.ok(screen.includes('onScroll={handlePagerScroll}'));
  assert.ok(screen.includes('scrollEnabled={!isPagerTransitioning}'));
  assert.ok(screen.includes('scrollTo(pagerRef, offset, 0, false)'));
  assert.ok(screen.includes('x: nextIndex * viewportWidth'));
  assert.ok(screen.includes("pagerContent: { flexDirection: 'row' }"));
  assert.ok(screen.includes('<LogistQueuePage />'));
  assert.ok(screen.includes('mountedTabIndexes'));
  assert.ok(screen.includes('ensureTabMounted(boundedIndex)'));
  assert.ok(screen.includes('ensureTabMounted(nextIndex)'));
  assert.ok(screen.includes('mountedTabIndexes.has(0)'));
  assert.ok(screen.includes('mountedTabIndexes.has(1)'));
  assert.ok(screen.includes('mountedTabIndexes.has(2)'));
  assert.ok(screen.includes('mountedTabIndexes.has(3)'));
  assert.equal(
    screen.includes('activeTabIndex === 0 ? <LogistQueuePage />'),
    false,
  );
  assert.ok(screen.includes("label: 'Черга'"));
  assert.ok(screen.includes("label: 'У роботі'"));
  assert.ok(screen.includes("label: 'Ресурси'"));
  assert.ok(screen.includes("label: 'Акаунт'"));
  assert.ok(screen.includes('MobileWorkspaceTabBar'));
  assert.equal(screen.includes('>ЛОГІСТ<'), false);
  assert.ok(queuePage.includes('useAppServices()'));
  assert.equal(queuePage.includes('>ЛОГІСТ<'), false);
  assert.ok(queuePage.includes('useLogistQueue(ordersService)'));
  assert.ok(queueHook.includes('useOrders'));
  assert.ok(queueHook.includes('ensureLoaded'));
  assert.equal(queuePage.includes('mockOrderFixtures'), false);
});

test('logist pager animations never schedule React state through runOnJS', async () => {
  const screen = await read('apps/fleet-mobile/src/features/logist/LogistScreen.tsx');

  assert.equal(screen.includes('runOnJS('), false);
  assert.equal(screen.includes('  runOnJS,'), false);
  assert.ok(screen.includes('pagerTransitionTimerRef'));
  assert.ok(screen.includes('resourceTransitionTimerRef'));
  assert.ok(screen.includes('APP_PAGE_TRANSITION_DURATION_MS + 32'));
  assert.ok(screen.includes('tabTransitioning.value = false'));
  assert.ok(screen.includes('resourceTabTransitioning.value = false'));
});

test('resource tabs show the same no-data card with only contextual description changes', async () => {
  const screen = await read('apps/fleet-mobile/src/features/logist/LogistScreen.tsx');

  assert.ok(screen.includes('function ResourceStateCard({'));
  assert.ok(screen.includes('<ResourceStateCard loading message="Завантажуємо борти…" />'));
  assert.ok(screen.includes('<ResourceStateCard loading message="Завантажуємо водіїв…" />'));
  assert.equal((screen.match(/title="Поки що немає даних"/g) ?? []).length, 2);
  assert.ok(screen.includes('Коли борти стануть доступними, вони з’являться тут.'));
  assert.ok(screen.includes('Коли водії стануть доступними, вони з’являться тут.'));
  assert.equal(screen.includes('resourceRetryButton'), false);
  assert.equal(screen.includes('resourceRetryText'), false);
  assert.ok(screen.includes('resourceStateCard: {\n    alignItems: "center",\n    marginTop: 10'));
});

test('work tab is backed by the shared order projection and includes planned board assignments', async () => {
  const [rawScreen, workModel, dispatcher, dispatcherModel, attentionFooter] = await Promise.all([
    read('apps/fleet-mobile/src/features/logist/LogistScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/logistWorkModel.ts'),
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherScreen.tsx'),
    read('apps/fleet-mobile/src/features/dispatcher/dispatcherOrdersModel.ts'),
    read('apps/fleet-mobile/src/components/ui/AttentionFooter.tsx'),
  ]);
  const screen = rawScreen.replaceAll('"', "'");

  assert.ok(screen.includes('isAssignedWorkOrder'));
  assert.ok(workModel.includes("'scheduled', 'confirmed'"));
  assert.ok(screen.includes('Немає активної зміни'));
  assert.ok(screen.includes('getWorkAttentionReason'));
  assert.ok(screen.includes('Потребує уваги:'));
  assert.ok(screen.includes('<AttentionFooter'));
  assert.ok(screen.includes('attentionPresentation.shortLabel'));
  assert.ok(attentionFooter.includes('warningAccentSoft'));
  assert.ok(attentionFooter.includes('exclamationmark.triangle'));
  assert.ok(attentionFooter.includes('message: string'));
  assert.ok(screen.includes('workAttentionCard'));
  assert.ok(workModel.includes('Заплановано'));
  assert.ok(workModel.includes('Водій на місці подачі'));
  assert.ok(dispatcher.includes('getDispatcherAssignmentContext'));
  assert.ok(dispatcherModel.includes('order.assignedVehicle.boardNumber'));
  assert.ok(dispatcherModel.includes('Очікує відповіді водія'));
  assert.ok(screen.includes('styles.scheduledWorkCard'));
  assert.ok(screen.includes('styles.activeWorkCard'));
  assert.ok(screen.includes('attentionPresentation && styles.workAttentionCard'));
  assert.ok(screen.includes('plannedWorkCard'));
  assert.ok(screen.includes('plannedCardContent: { padding: 10 }'));
  assert.ok(screen.includes('useOrderArchive'));
  assert.ok(screen.includes('<SectionList'));
  assert.ok(screen.includes("kind: 'terminal'"));
  assert.ok(screen.includes('cancelledDocumentIcon'));
  assert.ok(screen.includes('cancelledStatusBadge'));
  assert.ok(screen.includes("order.status === 'completed'"));
  assert.ok(screen.includes('plannedDocumentIcon'));
  assert.ok(screen.includes('getWorkCardIcon'));
  assert.ok(screen.includes("android: 'verified'"));
  assert.ok(screen.includes("android: 'directions_car'"));
  assert.ok(screen.includes("android: 'location_on'"));
  assert.ok(screen.includes("android: 'near_me'"));
  assert.ok(screen.includes('plannedStatusBadge'));
  assert.ok(screen.includes('attentionStatusBadge'));
  assert.ok(screen.includes('attentionDocumentIcon'));
  assert.ok(screen.includes('attentionPickup'));
  assert.ok(screen.includes('colors.attentionAccent'));
  assert.ok(screen.includes('scheduledWorkCard'));
  assert.ok(screen.includes('activeWorkCard'));
  assert.ok(screen.includes('completedWorkCard'));
  assert.ok(screen.includes('pendingWorkCard: { borderColor: colors.danger }'));
  assert.ok(screen.includes('scheduledWorkCard: { borderColor: colors.primaryText }'));
  assert.ok(screen.includes('activeWorkCard: { borderColor: colors.success }'));
  assert.ok(screen.includes('completedWorkCard: { borderColor: colors.success }'));
  assert.ok(screen.includes('numberOfLines={2}'));
  assert.ok(screen.includes('getWorkStatusBadgeLabel'));
  assert.ok(screen.includes("'В дорозі до\\nпризначення'"));
  assert.ok(screen.includes('plannedOperationRow'));
  assert.ok(screen.includes('plannedPickupRow'));
  assert.ok(screen.includes('Плановий час'));
  assert.ok(screen.includes('workContent: {'));
  assert.equal(screen.includes('workContent: {\n    gap: 16,'), false);
  assert.ok(screen.includes('ListHeaderComponent={<View style={styles.workHeader}>'));
  assert.ok(screen.includes('style={styles.workFiltersScroll}'));
  assert.ok(screen.includes('contentContainerStyle={styles.workFiltersContent}'));
  assert.ok(screen.includes('ref={filtersScrollRef}'));
  assert.ok(screen.includes('workHeader: { gap: 12 }'));
  assert.ok(screen.includes('workFiltersScroll: { flexGrow: 0 }'));
  assert.ok(screen.includes('workFiltersContent: {'));
  assert.ok(screen.includes('workSectionHeader: {\n    marginTop: 18,\n    marginBottom: 9,'));
  assert.ok(screen.includes('virtualizedWorkCard: { marginBottom: 11 }'));
  assert.ok(screen.includes('resourceVirtualizedCard: { marginBottom: 11 }'));
  assert.ok(screen.includes('filtersScrollRef.current?.scrollTo({ animated: true, x: target, y: 0 })'));
  assert.ok(screen.includes('getWorkFilterScrollOffset(chipX, viewportWidth, contentWidth, offset)'));
  assert.equal(screen.includes('adjustsFontSizeToFit'), false);
  assert.equal(screen.includes("flexWrap: 'wrap'"), false);
  assert.equal(screen.includes('marginTop: -16'), false);
  assert.equal(screen.includes('listRef.current?.scrollToLocation'), false);
  assert.ok(screen.includes('pendingWorkCard'));
  assert.ok(screen.includes('pendingDocumentIcon'));
  assert.ok(screen.includes('pendingCardHeader'));
  assert.ok(screen.includes('pendingCardHeader: { paddingRight: 116 }'));
  assert.ok(screen.includes('pendingDocumentIcon: {'));
  assert.ok(screen.includes("alignSelf: 'flex-start'"));
  assert.ok(screen.includes("android: 'notifications_active'"));
  assert.ok(screen.includes('Очікує{`\\n`}підтвердження'));
  assert.ok(screen.includes('pendingCountdown'));
  assert.ok(screen.includes('pendingCountdownLabel'));
  assert.ok(screen.includes('До відповіді'));
  assert.ok(screen.includes('pendingCountdownBlock'));
  assert.ok(screen.includes("android: 'chevron_right'"));
  assert.ok(screen.includes('Залишилося ${countdown}'));
});

test('logist work all filter hides empty sections while specific filters keep empty state', async () => {
  const screen = (await read('apps/fleet-mobile/src/features/logist/LogistScreen.tsx'))
    .replaceAll('"', "'");

  assert.ok(screen.includes("useState<LogistWorkFilter>('all')"));
  assert.ok(screen.includes('completedArchive.totalCount'));
  assert.ok(screen.includes('cancelledArchive.totalCount'));
  assert.ok(screen.includes("selectedFilter === 'all'"));
  assert.ok(screen.includes('next.filter((section) => section.data.length > 0)'));
  assert.ok(screen.includes("selectedFilter === 'completed'"));
  assert.ok(screen.includes("selectedFilter === 'cancelled'"));
  assert.ok(screen.includes('completedArchive.items.slice(0, 10)'));
  assert.ok(screen.includes('cancelledArchive.items.slice(0, 10)'));
});

test('logist work tab exposes the same searchable order field as the queue', async () => {
  const [screen, model] = await Promise.all([
    read('apps/fleet-mobile/src/features/logist/LogistScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/logistQueueModel.ts'),
  ]);

  assert.ok(screen.includes('accessibilityLabel="Пошук у роботі"'));
  assert.ok(screen.includes('placeholder="Номер, адреса або замовник"'));
  assert.ok(screen.includes('onChangeText={setQuery}'));
  assert.ok(screen.includes('accessibilityLabel="Очистити пошук"'));
  assert.ok(screen.includes('matchesLogistOrderQuery(order, query)'));
  assert.ok(model.includes('export const matchesLogistOrderQuery'));
  assert.ok(model.includes('order.orderNumber'));
  assert.ok(model.includes('order.pickupAddress'));
  assert.ok(model.includes('order.destinationAddress'));
  assert.ok(model.includes('order.customerName'));
});

test('logist work distinguishes initial failure from stale cached orders and supports retry', async () => {
  const [screen, store] = await Promise.all([
    read('apps/fleet-mobile/src/features/logist/LogistScreen.tsx'),
    read('apps/fleet-mobile/src/state/OrdersStore.ts'),
  ]);

  assert.ok(screen.includes('lastSuccessfulSyncAt'));
  assert.ok(screen.includes('isInitialLoading'));
  assert.ok(screen.includes('isInitialError'));
  assert.ok(screen.includes('hasStaleData'));
  assert.ok(screen.includes('Не вдалося завантажити замовлення'));
  assert.ok(screen.includes('Дані можуть бути застарілими'));
  assert.ok(screen.includes('Остання успішна синхронізація:'));
  assert.ok(screen.includes('<RefreshControl'));
  assert.ok(screen.includes('onRefresh={() => void refreshVisibleData()}'));
  assert.ok(screen.includes('refreshing={pullRefreshing}'));
  assert.ok(screen.includes('onRetry={() => void refresh()}'));
  assert.ok(store.includes('lastSuccessfulSyncAt: new Date().toISOString()'));
  assert.ok(store.includes("status: this.snapshot.lastSuccessfulSyncAt"));
});

test('global order provider reconciles changed rows without mass detail polling', async () => {
  const [screen, provider] = await Promise.all([
    read('apps/fleet-mobile/src/features/logist/LogistScreen.tsx'),
    read('apps/fleet-mobile/src/state/OrdersProvider.tsx'),
  ]);

  assert.ok(provider.includes('void store.ensureLoaded()'));
  assert.ok(provider.includes("appState !== 'background' && appState !== 'inactive'"));
  assert.ok(provider.includes("currentUser?.role !== 'logist' && currentUser?.role !== 'dispatcher'"));
  assert.ok(provider.includes('new OrderDetailRefreshQueue((orderId) => store.getOrder(orderId))'));
  assert.ok(provider.includes('detailRefreshQueueRef.current?.enqueue(order.id)'));
  assert.ok(provider.includes('hasOrderListProjectionChanged(previousOrder, order)'));
  assert.ok(provider.includes('including after a card leaves work'));
  assert.ok(provider.includes('timeoutKeysRef'));
  assert.ok(provider.includes('store.timeoutPendingUrgentAssignment(order.id'));
  assert.ok(provider.includes('getOrderPollingDelay(intervalMs, consecutiveFailures)'));
  assert.ok(provider.includes("await store.refresh('silent').catch(() => undefined)"));
  assert.ok(provider.includes('setInterval(synchronizeManagementOrders, 1_000)'));
  assert.equal(provider.includes('LOGIST_CANONICAL_DETAIL_REFRESH_INTERVAL_MS'), false);
  assert.equal(provider.includes('canonicalDetailRefreshesRef'), false);
  assert.equal(provider.includes('const canonicalOrders ='), false);
  assert.ok(screen.includes('<LogistWorkPage />'));
  assert.equal(screen.includes('function LogistWorkPage({ isActive }'), false);
  assert.equal(screen.includes('PENDING_URGENT_DETAIL_REFRESH_INTERVAL_MS'), false);
  assert.equal(screen.includes('timeoutPendingUrgentAssignment'), false);
});

test('logist order detail exposes mock cancellation with a destructive confirmation', async () => {
  const [detail, model, server, sharedMock] = await Promise.all([
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderDetailScreen.tsx'),
    read('apps/fleet-mobile/src/services/orders/ordersModel.ts'),
    read('apps/fleet-mobile/scripts/shared-mock-server.mjs'),
    read('apps/fleet-mobile/src/services/mock/sharedMockClient.ts'),
  ]);

  assert.ok(model.includes('cancelOrder?'));
  assert.ok(sharedMock.includes("'orders', 'cancelOrder'"));
  assert.ok(server.includes("'cancelOrder'"));
  assert.ok(detail.includes('canCancelOrder'));
  assert.ok(detail.includes('Скасувати замовлення?'));
  assert.ok(detail.includes('order.status !== \'completed\''));
  assert.ok(detail.includes('order.status !== \'cancelled\''));
  assert.ok(detail.includes('destructive'));
  assert.ok(detail.includes('onCancellationComplete={goBack}'));
  assert.ok(detail.includes('closeSignal={cancelCloseSignal}'));
  assert.ok(detail.includes('onDismiss={handleCancelOrderDismiss}'));
  assert.ok(detail.includes('cancelCompletedRef.current = true'));
  assert.ok(detail.includes('onCancellationComplete?.()'));
  assert.equal(
    /const cancelCurrentOrder[\s\S]*?await load\(true\)/.test(detail),
    false,
  );
  assert.equal(detail.includes('Повідомити про проблему'), false);
});

test('logist queue exposes exclusive operational sections, search and refresh states', async () => {
  const [page, model] = await Promise.all([
    read('apps/fleet-mobile/src/features/logist/LogistQueuePage.tsx'),
    read('apps/fleet-mobile/src/features/logist/logistQueueModel.ts'),
  ]);

  assert.ok(page.includes('Потребують уваги'));
  assert.ok(page.includes('Термінові'));
  assert.ok(page.includes('Планові'));
  assert.ok(page.includes('Пошук у черзі'));
  assert.ok(page.includes('Фільтри черги'));
  assert.ok(page.includes('clearButtonMode="never"'));
  assert.ok(page.includes('styles.clearSearchButton'));
  assert.ok(page.includes('borderColor: colors.borderSubtle'));
  assert.ok(page.includes('borderRadius: 17'));
  assert.ok(page.includes("{ label: 'Усі', value: 'all' }"));
  assert.ok(page.includes("{ label: 'Потребують уваги', value: 'attention' }"));
  assert.equal(page.includes("{ label: 'Водій не підтвердив', value: 'driver_not_confirmed' }"), false);
  assert.ok(page.includes("{ label: 'Термінові', value: 'urgent' }"));
  assert.ok(page.includes("{ label: 'Планові', value: 'planned' }"));
  assert.ok(page.includes('accessibilityState={{ selected }}'));
  assert.ok(page.includes('style={styles.filtersScroll}'));
  assert.ok(page.includes('flexShrink: 0'));
  assert.ok(page.includes('numberOfLines={1}'));
  assert.ok(page.includes('filtersScrollRef.current?.scrollTo'));
  assert.ok(page.includes('RefreshControl'));
  assert.ok(page.includes('Черга порожня'));
  assert.ok(page.includes('Показано останні доступні дані'));
  assert.ok(model.includes("order.status === 'created'"));
  assert.ok(model.includes("order.status === 'waiting_logist'"));
  assert.ok(model.includes("order.priority === 'urgent'"));
});

test('mock queue contains real attention orders with the same card contract', async () => {
  const [page, fixtures] = await Promise.all([
    read('apps/fleet-mobile/src/features/logist/LogistQueuePage.tsx'),
    read('apps/fleet-mobile/src/services/orders/mockOrderFixtures.ts'),
  ]);

  assert.ok(page.includes('<QueueOrderCard'));
  assert.ok(page.includes('getAttentionPresentation(attention.attentionReason).shortLabel'));
  assert.ok(page.includes('getAttentionPresentation(attention.attentionReason).description'));
  for (const code of [
    'pickup_overdue',
    'pickup_soon',
    'driver_rejected',
    'driver_confirmation_timeout',
    'resource_unavailable',
    'assignment_conflict',
    'order_changed',
    'manual_attention',
  ]) {
    assert.ok(fixtures.includes(`'${code}'`), `fixture misses ${code}`);
  }
  assert.equal((fixtures.match(/id: 'mock-attention-/g) ?? []).length, 8);
});

test('logist order cards use category outlines and text-based accessibility', async () => {
  const page = await read(
    'apps/fleet-mobile/src/features/logist/LogistQueuePage.tsx',
  );

  assert.ok(page.includes("tone === 'attention' && styles.orderCardAttention"));
  assert.ok(page.includes("tone === 'urgent' && styles.orderCardUrgent"));
  assert.ok(page.includes("tone === 'planned' && styles.orderCardPlanned"));
  assert.ok(page.includes('borderColor: colors.attentionAccent'));
  assert.ok(page.includes('backgroundColor: colors.attentionAccentSoft'));
  assert.ok(page.includes('borderColor: colors.danger'));
  assert.ok(page.includes('borderColor: colors.primaryText'));
  assert.ok(page.includes('${tone === \'attention\' ? `${attentionAccessibility || attentionDescription}, ${priorityLabel}, ` : `${categoryLabel}, `}${classLabels[order.serviceClass]}'));
  assert.ok(page.includes('getAttentionPresentation(attention.attentionReason).shortLabel'));
  assert.ok(page.includes('getAttentionPresentation(attention.attentionReason).description'));
  assert.ok(page.includes('tone === \'attention\' ? `${attentionAccessibility || attentionDescription}, ${priorityLabel}, ` : `${categoryLabel}, `'));
  assert.ok(page.includes('{priorityLabel}'));
  assert.ok(page.includes('accessible'));
});

test('work archive loading keeps search and animated filter strip mounted', async () => {
  const page = await read('apps/fleet-mobile/src/features/logist/LogistScreen.tsx');
  const work = page.slice(page.indexOf('function LogistWorkPage()'), page.indexOf('interface WorkListItem'));
  const header = work.slice(work.indexOf('ListHeaderComponent='), work.indexOf('maxToRenderPerBatch'));

  // Empty cancelled archives re-enter loading when upgrading preview 10 -> 50.
  // Their state must not gate the controls or replace the native ScrollView.
  assert.ok(header.includes('{!isInitialLoading && !isInitialError ? ('));
  assert.equal(header.includes('{!showInitialLoading && !showInitialError ? ('), false);
  const strip = header.indexOf('accessibilityLabel="Фільтри роботи"');
  assert.ok(strip >= 0);
  assert.ok(header.indexOf('{isArchiveInitialLoading ? <WorkLoadingState />') > strip);
  assert.ok(header.indexOf('{isArchiveInitialError && selectedArchive ? (') > strip);
  assert.ok(work.includes('scrollTo({ animated: true, x: target, y: 0 })'));
});

test('queue filtering and refresh do not programmatically scroll past the header', async () => {
  const page = await read('apps/fleet-mobile/src/features/logist/LogistQueuePage.tsx');

  assert.ok(page.includes('<SectionList'));
  assert.ok(page.includes('setSelectedFilter(filter.value)'));
  assert.equal(page.includes('scrollToLocation'), false);
  assert.equal(page.includes('scrollToOffset'), false);
  assert.equal(page.includes('scrollToEnd'), false);
  assert.ok(page.includes('filtersScrollRef.current?.scrollTo'));
});

test('logist attention cards keep the schedule column beside badges', async () => {
  const page = await read(
    'apps/fleet-mobile/src/features/logist/LogistQueuePage.tsx',
  );

  assert.ok(page.includes('numberOfLines={1} style={styles.orderNumber}'));
  assert.ok(page.includes("schedule: { alignItems: 'flex-end', flexShrink: 0, minWidth: 84 }"));
});

test('logist can open a read-only order detail with board context and history', async () => {
  const [page, detail, detailModel, detailRoute, historyRoute, layout] = await Promise.all([
    read('apps/fleet-mobile/src/features/logist/LogistQueuePage.tsx'),
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderDetailScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/logistAssignedBoardContextModel.ts'),
    read('apps/fleet-mobile/src/app/(app)/logist/orders/[orderId].tsx'),
    read('apps/fleet-mobile/src/app/(app)/logist/orders/[orderId]/history.tsx'),
    read('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
  ]);

  assert.ok(page.includes('router.push(`/(app)/logist/orders/${order.id}`)'));
  assert.ok(detail.includes('export function LogistOrderDetailScreen()'));
  assert.ok(detail.includes('logistView={mode === "logist"}'));
  assert.ok(detail.includes('financialView'));
  assert.ok(detail.includes('LogistOperationalContext'));
  assert.ok(detail.includes('Призначення та виконання'));
  assert.ok(detail.includes('LogistAttentionNotice'));
  assert.ok(detail.includes('borderLeftWidth: 7'));
  assert.ok(detail.includes('getAttentionPresentation(reason)'));
  assert.ok(detail.includes('attentionNoticeDescription'));
  assert.equal(detail.includes('attentionNoticeAction'), false);
  assert.equal(detail.includes('presentation.action'), false);
  assert.ok(detail.includes('order.financialPlan'));
  assert.ok(detail.includes('Планова виплата виконавцю, грн'));
  assert.ok(detail.includes('Залишок компанії, грн'));
  assert.ok(detail.includes('Призначений борт'));
  assert.ok(detail.includes('ios: "car"'));
  assert.ok(detail.includes('value="Борт не призначено"'));
  assert.ok(detail.includes('Поточний водій'));
  assert.ok(detail.includes('LogistBoardRow'));
  assert.ok(detailModel.includes('activeVehicleShift'));
  assert.ok(detail.includes('ios: "person.crop.circle"'));
  assert.ok(detail.includes('point.topleft.down.curvedto.point.bottomright.up'));
  assert.equal(detail.includes('label="Автомобіль"'), false);
  assert.equal(detail.includes('Стан призначення'), false);
  assert.ok(detailModel.includes('buildLogistAssignedBoardContext'));
  assert.ok(detailModel.includes("shift.vehicleId === vehicleId && shift.status === 'active'"));
  assert.ok(detailModel.includes('boardName: vehicle.boardNumber'));
  assert.equal(detailModel.includes('model: vehicle.model'), false);
  assert.ok(detail.includes('Потребує уваги'));
  assert.ok(detail.includes('getAttentionChangedFieldsText'));
  assert.ok(detail.includes('changedFieldsText'));
  assert.ok(detail.includes('presentation.title'));
  assert.ok(detail.includes('ConfirmModal'));
  assert.ok(detail.includes('isUrgentResponseOrder(order)'));
  assert.ok(detail.includes('needsReassignmentChoice'));
  assert.ok(detail.includes('getLogistAssignmentAction(order)'));
  assert.ok(detail.includes('assignmentCopy.label'));
  assert.ok(detail.includes('Обрати інший борт'));
  assert.ok(detail.includes('До умов виконання'));
  assert.ok(detail.includes('До вибору борта'));
  assert.ok(detail.includes('Залишити поточний борт'));
  assert.ok(detail.includes('Змінити призначення'));
  assert.ok(detail.includes('pendingModal'));
  assert.ok(detail.includes('openChangeAssignment'));
  assert.ok(detail.includes('handleModalClosed'));
  assert.ok(detail.includes('onCancel={openChangeAssignment}'));
  assert.ok(detail.includes('reviewCloseSignal'));
  assert.ok(detail.includes('closeSignal={reviewCloseSignal}'));
  assert.ok(detail.includes("setPendingModal('dismiss')"));
  assert.ok(detail.includes("submitAction('confirm_review')"));
  assert.ok(detail.includes('handleReviewDismiss'));
  assert.ok(detail.includes('Залишити поточний борт'));
  assert.ok(detail.includes('Попереднє призначення завершено. Замовлення потрібно закріпити за іншим бортом. Збережені тривалість і планова виплата залишилися в чернетці. Перевірте умови або одразу оберіть доступний борт.'));
  assert.ok(detail.includes('router.push(`/(app)/logist/orders/${order.id}/conditions`)'));
  assert.ok(detail.includes('router.push(`/(app)/logist/orders/${order.id}/vehicles`)'));
  assert.equal((detail.match(/onDismiss=\{closeModal\}/g) ?? []).length, 2);
  assert.equal(detail.includes('open_pending_urgent'), false);
  assert.equal(detail.includes('Скасувати й перепризначити'), false);
  assert.ok(detail.includes('/(app)/logist/orders/${id}/history'));
  assert.ok(detailRoute.includes('LogistOrderDetailScreen'));
  assert.ok(historyRoute.includes('LogistOrderHistoryScreen'));
  assert.ok(layout.includes('name="logist/orders/[orderId]"'));
  assert.ok(layout.includes('name="logist/orders/[orderId]/history"'));
  assert.ok(layout.includes("expectedScreen === 'logist'"));
  assert.ok(layout.includes("segments.includes('logist')"));
  assert.equal(detail.includes('updateOrder('), false);
});

test('dismissing a choice modal does not trigger its secondary action', async () => {
  const confirmModal = await read(
    'apps/fleet-mobile/src/features/driver/components/ConfirmModal.tsx',
  );

  assert.ok(confirmModal.includes('onDismiss?: () => void;'));
  assert.ok(confirmModal.includes('onClose={onDismiss ?? onCancel}'));
  assert.ok(confirmModal.includes('onPress={onCancel}'));
});

test('logist chooses a board from the second step with a compact vehicle grid', async () => {
  const [detail, candidates, candidateModel, route, layout] = await Promise.all([
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderDetailScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/LogistVehicleCandidatesScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/logistVehicleCandidatesModel.ts'),
    read('apps/fleet-mobile/src/app/(app)/logist/orders/[orderId]/assign.tsx'),
    read('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
  ]);

  assert.ok(detail.includes('getLogistAssignmentAction(order)'));
  assert.ok(detail.includes('Обрати інший борт'));
  assert.ok(detail.includes('Як продовжити?'));
  assert.ok(detail.includes('До умов виконання'));
  assert.ok(detail.includes('До вибору борта'));
  assert.ok(detail.includes('createDefaultLogistAssignmentDraft'));
  assert.ok(detail.includes('saveLogistAssignmentDraft(order.id'));
  assert.equal(detail.includes('/(app)/logist/orders/${id}/assign'), false);
  assert.ok(candidates.includes('buildLogistVehicleCandidates'));
  assert.ok(candidates.includes('Доступні з попередженням'));
  assert.ok(candidates.includes('Недоступні'));
  assert.ok(candidates.includes('Вибір борта'));
  assert.ok(candidates.includes('Крок 2 з 3'));
  assert.ok(candidates.includes('Планова виплата виконавцю'));
  assert.ok(candidates.includes('availabilityStrip'));
  assert.ok(candidateModel.includes('Наступний інтервал'));
  assert.ok(candidateModel.includes('Вільний на весь період'));
  assert.ok(candidates.includes('hasCandidateNeighborOrders'));
  assert.ok(candidates.includes('Попереднє замовлення'));
  assert.ok(candidates.includes('Наступне замовлення'));
  assert.ok(candidateModel.includes('Недоступний борт'));
  assert.ok(candidates.includes('<AttentionFooter message={candidate.reason} />'));
  assert.ok(candidates.includes('warningSources'));
  assert.ok(candidates.includes('previousOrderHasWarning'));
  assert.ok(candidates.includes('nextOrderHasWarning'));
  assert.ok(candidates.includes('{!unavailable ? <View style={styles.orderSchedule}>'));
  assert.equal(candidates.includes('LogistWarningAssignmentModal'), false);
  assert.equal(candidates.includes('assignVehicle(id'), false);
  assert.ok(candidates.includes('router.push(`/(app)/logist/orders/${id}/confirm`)'));
  assert.ok(candidates.includes('Призначити ${selectedCandidate.vehicle.boardNumber}'));
  assert.ok(candidates.includes("android: 'directions_car'"));
  assert.ok(candidates.includes("ios: 'car'"));
  assert.ok(candidates.includes('disabled={unavailable}'));
  assert.ok(candidates.includes("refreshing={state.status === 'loading' && state.order !== null}"));
  assert.equal(candidates.includes("refreshing={state.status === 'loading' || !isReady}"), false);
  assert.ok(candidates.includes('await Promise.all([load(true), refreshFleet()])'));
  assert.ok(route.includes('LogistVehicleCandidatesScreen'));
  assert.ok(layout.includes('name="logist/orders/[orderId]/assign"'));
  assert.ok(candidates.includes('getLogistAssignmentDraft'));
});

test('vehicle choice keeps the conditions draft and has stable loading and selection contracts', async () => {
  const candidates = await read(
    'apps/fleet-mobile/src/features/logist/LogistVehicleCandidatesScreen.tsx',
  );

  assert.ok(candidates.includes('router.replace(`/(app)/logist/orders/${id}/conditions`)'));
  assert.ok(candidates.includes('getEstimatedEndAt(state.order.scheduledAt, assignmentDraft.durationMinutes)'));
  assert.ok(candidates.includes('Планова виплата виконавцю'));
  assert.ok(candidates.includes('З умов виконання'));
  assert.ok(candidates.indexOf('title="Доступні борти"') < candidates.indexOf('title="Доступні з попередженням"'));
  assert.ok(candidates.indexOf('title="Доступні з попередженням"') < candidates.indexOf('title="Недоступні борти"'));
  assert.ok(candidates.includes('accessibilityRole="radio"'));
  assert.ok(candidates.includes('accessibilityState={{ disabled: unavailable, selected }}'));
  assert.ok(candidates.includes('candidateSelectedOutline'));
  assert.ok(candidates.includes('position: \'absolute\''));
  assert.ok(candidates.includes('warningSourceDescription'));
  assert.ok(candidates.includes('previousOrderHasWarning && styles.nextOrderValueWarning'));
  assert.ok(candidates.includes('nextOrderHasWarning && styles.nextOrderValueWarning'));
  assert.ok(candidates.includes('disabled={unavailable}'));
  assert.ok(candidates.includes('{!unavailable ? <View style={styles.orderSchedule}>'));
  assert.ok(candidates.includes('Призначити ${selectedCandidate.vehicle.boardNumber}'));
  assert.ok(candidates.includes('Скасувати'));
  assert.ok(candidates.includes("refreshing={state.status === 'loading' && state.order !== null}"));
  assert.ok(candidates.includes("state.status === 'success' && config.apiMode !== 'http' && !isReady ? <StateCard loading"));
  assert.equal(candidates.includes("refreshing={state.status === 'loading' || !isReady}"), false);
});

test('assignment confirmation is the third step and rechecks the selected board before assigning', async () => {
  const [confirmation, route, layout] = await Promise.all([
    read('apps/fleet-mobile/src/features/logist/LogistAssignmentConfirmationScreen.tsx'),
    read('apps/fleet-mobile/src/app/(app)/logist/orders/[orderId]/confirm.tsx'),
    read('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
  ]);

  assert.ok(route.includes('LogistAssignmentConfirmationScreen'));
  assert.ok(layout.includes('name="logist/orders/[orderId]/confirm"'));
  assert.ok(confirmation.includes('Підтвердження'));
  assert.ok(confirmation.includes('Крок 3 з 3'));
  assert.ok(confirmation.includes('Підтвердити призначення'));
  assert.ok(confirmation.includes('isOrderVersionConflict(cause)'));
  assert.ok(confirmation.includes('await load()'));
  assert.ok(confirmation.includes('Дані замовлення оновлено'));
  assert.ok(confirmation.includes('Планова виплата виконавцю'));
  assert.ok(confirmation.includes('Ціна для клієнта'));
  assert.ok(confirmation.includes('buildLogistVehicleCandidates'));
  assert.ok(confirmation.includes("selectedCandidate.availability === 'unavailable'"));
  assert.ok(confirmation.includes('Ризик у графіку'));
  assert.ok(confirmation.includes('Після призначення водій отримає замовлення'));
  assert.ok(confirmation.includes('Замовлення буде закріплене за бортом'));
  assert.ok(confirmation.includes('assignVehicle(id'));
  assert.ok(confirmation.includes('plannedExecutorPaymentMinor: draft.executorPaymentMinor'));
  assert.ok(confirmation.includes('clearLogistAssignmentDraft(id)'));
  assert.ok(confirmation.includes("state.order.priority === 'planned'"));
  assert.ok(confirmation.includes('/result'));
  assert.ok(confirmation.includes('/waiting'));
  assert.ok(confirmation.includes('Повернутися до вибору'));
  assert.ok(confirmation.includes('accessibilityRole="alert"'));
  assert.ok(confirmation.includes('router.canGoBack()'));
  assert.ok(confirmation.includes('router.back();'));
});

test('urgent waiting, refusal response and accepted screens share protected navigation', async () => {
  const [waiting, waitingModel, accepted, acceptedModel, response, responseModel, waitingRoute, acceptedRoute, responseRoute, layout, rawLogist, workModel, ordersProvider] = await Promise.all([
    read('apps/fleet-mobile/src/features/logist/LogistUrgentWaitingScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/logistUrgentWaitingModel.ts'),
    read('apps/fleet-mobile/src/features/logist/LogistUrgentAcceptedScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/logistUrgentAcceptedModel.ts'),
    read('apps/fleet-mobile/src/features/logist/LogistUrgentResponseScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/logistUrgentResponseModel.ts'),
    read('apps/fleet-mobile/src/app/(app)/logist/orders/[orderId]/waiting.tsx'),
    read('apps/fleet-mobile/src/app/(app)/logist/orders/[orderId]/accepted.tsx'),
    read('apps/fleet-mobile/src/app/(app)/logist/orders/[orderId]/urgent-response.tsx'),
    read('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
    read('apps/fleet-mobile/src/features/logist/LogistScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/logistWorkModel.ts'),
    read('apps/fleet-mobile/src/state/OrdersProvider.tsx'),
  ]);
  const logist = rawLogist.replaceAll('"', "'");
  assert.ok(waiting.includes('Очікує підтвердження'));
  assert.ok(waiting.includes('Вийти з очікування'));
  assert.ok(waiting.includes("router.dismissTo('/(app)/logist?tab=work')"));
  assert.ok(logist.includes('useLocalSearchParams'));
  assert.ok(logist.includes('LOGIST_TABS.findIndex'));
  assert.ok(waiting.includes('Скасувати призначення'));
  assert.ok(waiting.includes('ConfirmModal'));
  assert.ok(waiting.includes('Скасувати очікування?'));
  assert.ok(waiting.includes('Залишити очікування'));
  assert.ok(!waiting.includes('timeoutPendingUrgentAssignment'));
  assert.ok(ordersProvider.includes('store.timeoutPendingUrgentAssignment'));
  assert.ok(waiting.includes('cancelPendingUrgentAssignment'));
  assert.ok(waiting.includes('Linking.openURL'));
  assert.ok(waiting.includes('Демо-відповідь водія'));
  assert.ok(waiting.includes('Симулювати підтвердження водія'));
  assert.ok(waiting.includes('Симулювати невзяття замовлення'));
  assert.ok(waiting.includes('useAppServices'));
  assert.ok(waiting.includes('mockScenario.confirmUrgentAssignment'));
  assert.ok(waiting.includes("config.apiMode !== 'http'"));
  assert.ok(waiting.includes("preview: '1'"));
  assert.ok(waiting.includes('isUrgentResponseOrder'));
  assert.ok(waiting.includes('router.replace(`/(app)/logist/orders/${id}/accepted`)'));
  assert.ok(waiting.includes("pathname: '/(app)/logist/orders/[orderId]/urgent-response'"));
  assert.ok(waiting.includes('rejectedBoard: previousVehicle.boardNumber'));
  assert.ok(waiting.includes('rejectedDriver: previousDriverName'));
  assert.ok(waiting.includes('sync.start()'));
  assert.ok(waiting.includes('realtime?.subscribeStatus'));
  assert.ok(!waiting.includes('}, 2_000);'));
  assert.ok(waitingModel.includes('isPendingUrgentAssignment'));
  assert.ok(waitingModel.includes('getUrgentWaitingSeconds'));
  assert.ok(waitingRoute.includes('LogistUrgentWaitingScreen'));
  assert.ok(accepted.includes('Борт призначено'));
  assert.ok(accepted.includes('Водій підтвердив готовність до виконання замовлення'));
  assert.ok(accepted.includes('Підсумок замовлення'));
  assert.ok(accepted.includes('Пріоритет'));
  assert.ok(accepted.includes('priorityLabels[order.priority]'));
  assert.ok(accepted.includes('Ціна для клієнта'));
  assert.ok(accepted.includes('Планова виплата виконавцю'));
  assert.ok(accepted.includes('До замовлення'));
  assert.ok(accepted.includes('До черги'));
  assert.ok(accepted.includes("router.dismissTo('/(app)/logist')"));
  assert.ok(!accepted.includes('Зателефонувати водію'));
  assert.ok(!accepted.includes('Назад до замовлень у роботі'));
  assert.ok(acceptedModel.includes("order.assignment?.status === 'confirmed'"));
  assert.ok(response.includes('Що далі?'));
  assert.ok(response.includes('style={styles.hero}'));
  assert.ok(response.includes('{responseTitle}'));
  assert.ok(response.includes('urgentResponseIdentityCodes'));
  assert.ok(response.includes('shouldShowResponseIdentity'));
  assert.ok(response.includes('rejectionCard'));
  assert.ok(response.includes("android: 'directions_car'"));
  assert.ok(response.includes("ios: 'car'"));
  assert.ok(response.includes("ios: 'person.crop.circle'"));
  assert.ok(response.includes('nextCardContent'));
  assert.ok(response.includes("android: 'assignment_return'"));
  assert.ok(response.includes("ios: 'arrow.uturn.backward.circle'"));
  assert.ok(response.includes('style={styles.rejectionRowIcon}'));
  assert.ok(response.includes("nextCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 18, borderWidth: 1, padding: 8"));
  assert.ok(response.includes("nextCardContent: { alignItems: 'flex-start', flexDirection: 'row', gap: 6"));
  assert.ok(response.indexOf('style={styles.hero}') < response.indexOf('styles.rejectionCard'));
  assert.ok(response.indexOf('styles.rejectionCard') < response.indexOf('styles.nextCard'));
  assert.ok(response.includes('Вибрати інший борт'));
  assert.ok(response.includes('Як продовжити?'));
  assert.ok(response.includes('onDismiss={() => setContinueModalVisible(false)}'));
  assert.ok(response.includes('До умов виконання'));
  assert.ok(response.includes('До вибору борта'));
  assert.ok(response.includes('Попереднє призначення завершено. Замовлення потрібно закріпити за іншим бортом. Збережені тривалість і планова виплата залишилися в чернетці. Перевірте умови або одразу оберіть доступний борт.'));
  assert.ok(responseModel.includes('driver_rejected'));
  assert.ok(responseModel.includes('driver_confirmation_timeout'));
  assert.ok(responseModel.includes('resource_unavailable'));
  assert.ok(response.includes('previewRequested'));
  assert.ok(response.includes('Причина невзяття'));
  assert.ok(response.includes('Застосувати відмову'));
  assert.ok(response.includes('mockScenario.rejectUrgentAssignment'));
  assert.ok(response.includes('rejectUrgentAssignmentForVehicleBreakdown'));
  assert.ok(response.includes('Таймаут підтвердження'));
  assert.ok(response.includes("config.apiMode !== 'http'"));
  assert.ok(acceptedRoute.includes('LogistUrgentAcceptedScreen'));
  assert.ok(responseRoute.includes('LogistUrgentResponseScreen'));
  assert.ok(layout.includes('name="logist/orders/[orderId]/waiting"'));
  assert.ok(layout.includes('name="logist/orders/[orderId]/accepted"'));
  assert.ok(layout.includes('name="logist/orders/[orderId]/urgent-response"'));
  assert.ok(logist.includes('Очікує підтвердження'));
  assert.ok(logist.includes('Призначені та виконуються'));
  assert.ok(logist.includes('isPendingUrgentWorkOrder'));
  assert.ok(logist.includes('/waiting'));
  assert.ok(ordersProvider.includes('store.timeoutPendingUrgentAssignment(order.id'));
  assert.ok(logist.includes('logistWorkFilterLabels'));
  assert.ok(workModel.includes("active: 'Активні'"));
  assert.ok(workModel.includes("all: 'Усі'"));
  assert.ok(workModel.includes("completed: 'Завершені'"));
  assert.ok(workModel.includes("cancelled: 'Скасовані'"));
  assert.ok(logist.includes('Фільтри роботи'));
  assert.ok(logist.includes('workFiltersScroll'));
  assert.ok(logist.includes('workFilterCount'));
  assert.ok(logist.includes("useState<LogistWorkFilter>('all')"));
  assert.ok(logist.includes('useOrderArchive'));
  assert.ok(logist.includes('completedArchive.totalCount'));
  assert.ok(logist.includes('cancelledArchive.totalCount'));
});

test('urgent confirmation replaces the waiting step only once across repeated store updates', async () => {
  const waiting = await read('apps/fleet-mobile/src/features/logist/LogistUrgentWaitingScreen.tsx');

  assert.ok(waiting.includes('confirmedNavigationOrderId'));
  assert.ok(waiting.includes('confirmedNavigationOrderId.current === id'));
  assert.ok(waiting.includes('router.replace(`/(app)/logist/orders/${id}/accepted`)'));
  assert.equal(waiting.includes('router.push(`/(app)/logist/orders/${id}/accepted`)'), false);
});

test('planned assignment opens a protected result screen with compact operational context', async () => {
  const [result, resultModel, route, layout] = await Promise.all([
    read('apps/fleet-mobile/src/features/logist/LogistAssignmentResultScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/logistAssignmentResultModel.ts'),
    read('apps/fleet-mobile/src/app/(app)/logist/orders/[orderId]/result.tsx'),
    read('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
  ]);

  assert.ok(route.includes('LogistAssignmentResultScreen'));
  assert.ok(layout.includes('name="logist/orders/[orderId]/result"'));
  assert.ok(result.includes('isSuccessfulPlannedAssignment'));
  assert.equal((result.match(/<InfoCard(?:\s|>)/g) ?? []).length, 1);
  assert.ok(resultModel.includes("order.priority === 'planned'"));
  assert.ok(resultModel.includes("order.assignment?.status === 'scheduled'"));
  assert.ok(resultModel.includes("order.status === 'assigned'"));
  assert.ok(resultModel.includes('order.assignedVehicle !== null'));
  assert.ok(result.includes('Борт призначено'));
  assert.ok(result.includes('Майбутній водій побачить його після відкриття зміни.'));
  assert.ok(result.includes('Планова виплата'));
  assert.ok(result.includes('plannedExecutorPaymentMinor'));
  assert.ok(result.includes('getOrderCurrentDriver'));
  assert.ok(result.includes('Підсумок замовлення'));
  assert.ok(result.includes('Подача'));
  assert.ok(result.includes('Призначення'));
  assert.ok(result.includes('locationsRow'));
  assert.ok(result.includes('alignRight'));
  assert.ok(result.includes('routeRowRight'));
  assert.ok(result.includes('routeHeadingRight'));
  assert.ok(result.includes('metaColumnRight'));
  assert.ok(result.includes('financialColumnRight'));
  assert.ok(result.includes('</View>\n                <View style={styles.divider} />\n                <InfoRow icon={{ android: \'sell\''));
  assert.ok(result.includes('Операція'));
  assert.ok(result.includes('label="Поточний водій" last value={driver.name}'));
  assert.ok(result.includes('Ціна для клієнта'));
  assert.ok(result.includes('Планова виплата виконавцю'));
  assert.ok(result.includes("ios: 'tag'"));
  assert.ok(result.includes("ios: 'car'"));
  assert.ok(result.includes("ios: 'person.crop.circle'"));
  assert.ok(result.includes('MetaRow'));
  assert.ok(result.includes('FinancialRow'));
  assert.ok(result.includes('До замовлення'));
  assert.ok(result.includes('До черги'));
  assert.ok(result.includes('content: { gap: 10, padding: 16 }'));
  assert.ok(result.includes("fontSize: 13, fontWeight: '600', lineHeight: 19, marginTop: 6"));
  assert.ok(result.includes("router.dismissTo('/(app)/logist')"));
  assert.ok(result.includes('router.replace(`/(app)/logist/orders/${id}`)'));
  assert.ok(result.includes("getOrderDetailHref('logist', id, 'queue')"));
});

test('successful assignment details clear the master and return logist to queue', async () => {
  const [detail, logist, accepted, result] = await Promise.all([
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderDetailScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/LogistScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/LogistUrgentAcceptedScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/LogistAssignmentResultScreen.tsx'),
  ]);

  assert.ok(detail.includes('getLogistOrderReturnTarget(returnTo)'));
  assert.ok(detail.includes('router.dismissTo(getWorkspaceRootHref("logist", logistReturnTarget))'));
  assert.ok(logist.includes('changeTab(requestedTabIndex)'));
  assert.ok(accepted.includes("getOrderDetailHref('logist', id, 'queue')"));
  assert.ok(result.includes("getOrderDetailHref('logist', id, 'queue')"));
});

test('logist wizard keeps linear back navigation and has direct-route fallbacks', async () => {
  const [conditions, vehicles, confirmation] = await Promise.all([
    read('apps/fleet-mobile/src/features/logist/LogistAssignmentConditionsScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/LogistVehicleCandidatesScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/LogistAssignmentConfirmationScreen.tsx'),
  ]);

  for (const source of [conditions, vehicles, confirmation]) {
    assert.ok(source.includes('router.canGoBack()'));
    assert.ok(source.includes('getLogistWizardFallbackHref'));
  }
});

test('logist starts assignment with conditions before opening vehicle candidates', async () => {
  const [detail, conditions, conditionsRoute, vehiclesRoute, layout] = await Promise.all([
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderDetailScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/LogistAssignmentConditionsScreen.tsx'),
    read('apps/fleet-mobile/src/app/(app)/logist/orders/[orderId]/conditions.tsx'),
    read('apps/fleet-mobile/src/app/(app)/logist/orders/[orderId]/vehicles.tsx'),
    read('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
  ]);

  assert.ok(detail.includes('/(app)/logist/orders/${order.id}/conditions'));
  assert.ok(conditions.includes('Умови виконання'));
  assert.ok(conditions.includes('Крок 1 з 3'));
  assert.ok(conditions.includes('Keyboard.dismiss()'));
  assert.ok(conditions.includes('attentionCompactBlock'));
  assert.ok(conditions.includes('attentionCompactBlock: { gap: 2 }'));
  assert.ok(conditions.includes('attentionCompactTitle'));
  assert.ok(conditions.includes('attentionCompactDescription'));
  assert.ok(conditions.includes('attentionCompactDivider'));
  assert.ok(conditions.includes("attentionCompactTitle: { color: colors.text, fontSize: 14"));
  assert.ok(conditions.includes("attentionCompactDescription: { color: colors.textSecondary, fontSize: 12"));
  assert.ok(conditions.includes('index < reasons.length - 1'));
  assert.ok(conditions.includes('getLogistConditionsAttentionContent(reason)'));
  assert.ok(conditions.includes('borderLeftWidth: 7'));
  assert.ok(conditions.includes('colors.attentionAccentSoft'));
  assert.equal(conditions.includes('Попереднє призначення'), false);
  assert.equal(conditions.includes('Причина несправності:'), false);
  assert.equal(conditions.includes('DriverRejectionAttentionContent'), false);
  assert.equal(conditions.includes('ResourceUnavailableAttentionContent'), false);
  assert.equal(conditions.includes('serviceClassLabel'), false);
  assert.ok(conditions.includes('План виконання'));
  assert.ok(conditions.includes('Фінансові умови'));
  assert.ok(conditions.includes('Орієнтовна тривалість'));
  assert.ok(conditions.includes('DispatcherTimePicker'));
  assert.ok(conditions.includes('title="Орієнтовна тривалість"'));
  assert.ok(conditions.includes('Планова виплата виконавцю'));
  assert.ok(conditions.includes('Залишок компанії'));
  assert.ok(conditions.includes('Підібрати борт'));
  assert.ok(conditions.includes('/(app)/logist/orders/${id}/vehicles'));
  assert.ok(conditionsRoute.includes('LogistAssignmentConditionsScreen'));
  assert.ok(vehiclesRoute.includes('LogistVehicleCandidatesScreen'));
  assert.ok(layout.includes('name="logist/orders/[orderId]/conditions"'));
  assert.ok(layout.includes('name="logist/orders/[orderId]/vehicles"'));
});

test('logist resources expose the board-focused read model without list commands', async () => {
  const [screen, resourceCard, hook, model, route, layout, routeScreens, accountPage] = await Promise.all([
    read('apps/fleet-mobile/src/features/logist/LogistScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/LogistVehicleResourceCard.tsx'),
    read('apps/fleet-mobile/src/features/logist/useLogistResources.ts'),
    read('apps/fleet-mobile/src/features/logist/logistResourcesModel.ts'),
    read('apps/fleet-mobile/src/app/(app)/logist/resources/[vehicleId].tsx'),
    read('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
    read('apps/fleet-mobile/src/features/admin/AdminRouteScreens.tsx'),
    read('apps/fleet-mobile/src/components/WorkspaceAccountPage.tsx'),
  ]);

  assert.ok(screen.includes('Ресурси'));
  assert.ok(screen.includes('resourceSegmentedControl'));
  assert.ok(screen.includes('resourceSegmentIndicator'));
  assert.ok(screen.includes('resourceTabProgress.value = withTiming('));
  assert.ok(screen.includes('duration: APP_PAGE_TRANSITION_DURATION_MS'));
  assert.ok(screen.includes('easing: APP_PAGE_TRANSITION_EASING'));
  assert.ok(screen.includes('alwaysBounceHorizontal={false}'));
  assert.ok(screen.includes('bounces={false}'));
  assert.ok(screen.includes('overScrollMode="never"'));
  assert.ok(screen.includes('pagingEnabled'));
  assert.ok(screen.includes('onMomentumScrollEnd={finishResourcePagerScroll}'));
  assert.ok(screen.includes('onScroll={resourcePagerScrollHandler}'));
  assert.ok(screen.includes('resourcePagerContent: { flexDirection: "row", flexGrow: 1 }'));
  assert.ok(screen.includes('height: "100%"'));
  assert.ok(screen.includes('minHeight: 0'));
  assert.ok(screen.includes('resourceStatusSectionHeaderWithCardGap'));
  assert.ok(screen.includes('marginTop: 18'));
  assert.ok(screen.includes('marginBottom: 9'));
  assert.ok(screen.includes('Борти'));
  assert.ok(screen.includes('Водії'));
  assert.equal(screen.includes('resourceListHeader'), false);
  assert.equal(screen.includes('Оновити ресурси'), false);
  assert.ok(screen.includes('LogistVehicleResourceCard'));
  assert.equal(screen.includes('useFocusEffect'), false);
  assert.ok(resourceCard.includes('styles.number'));
  assert.ok(resourceCard.includes('styles.metaRow'));
  assert.ok(resourceCard.includes('item.vehicle.plateNumber'));
  assert.ok(screen.includes('router.push(`/(app)/logist/resources/${item.id}`)'));
  assert.ok(screen.includes('getLogistResourceSections'));
  assert.ok(screen.includes('scrollToVehicleSection'));
  assert.ok(screen.includes('onPress={() => scrollToVehicleSection("free")}'));
  assert.ok(screen.includes('onPress={() => scrollToVehicleSection("working")}'));
  assert.ok(screen.includes('onPress={() => scrollToVehicleSection("broken")}'));
  assert.ok(resourceCard.includes('getResourceStatusBadgeLabel'));
  assert.ok(resourceCard.includes('numberOfLines={2}'));
  assert.equal(screen.includes('resourceListSeparator'), false);
  assert.equal(screen.includes('Примусово завершити зміну'), false);
  assert.equal(screen.includes('endShift(shift.id)'), false);
  assert.ok(hook.includes('useAdminVehicles'));
  assert.ok(hook.includes('logistVehiclesService'));
  assert.ok(hook.includes('useOrders()'));
  assert.ok(hook.includes('const refreshVehicles = vehiclesState.refresh;'));
  assert.ok(hook.includes('Promise.all([refreshVehicles(), refreshOrders()])'));
  assert.ok(hook.includes('[refreshOrders, refreshVehicles]'));
  assert.equal(hook.includes('[refreshOrders, vehiclesState]'), false);
  assert.ok(model.includes('assignedVehicle'));
  assert.ok(model.includes('upcomingOrders'));
  assert.ok(model.includes('getLogistResourcesSummary'));
  assert.ok(model.includes('getLogistResourceSections'));
  assert.ok(model.includes("operationalLabel: 'Вільний'"));
  assert.equal(model.includes("operationalLabel: 'Подача минула'"), false);
  assert.ok(route.includes('LogistVehicleDetailRouteScreen'));
  assert.ok(route.includes("@/features/admin/AdminRouteScreens"));
  assert.ok(layout.includes('name="logist/resources/[vehicleId]"'));
  assert.ok(layout.includes('name="logist/resources/[vehicleId]/edit"'));
  assert.ok(routeScreens.includes('LogistEditVehicleRouteScreen'));
  assert.ok(routeScreens.includes("canManageVehicles={workspace === 'admin'}"));
  assert.ok(routeScreens.includes('<Redirect href={`/(app)/logist/resources/${id}`} />'));
  assert.ok(screen.includes('<WorkspaceAccountPage'));
  assert.ok(screen.includes('roleLabel="Логіст"'));
  assert.ok(accountPage.includes('Вийти з акаунта'));
  assert.ok(accountPage.includes('Контактні дані'));
  assert.ok(accountPage.includes('Електронна пошта'));
  assert.ok(accountPage.includes('value={formatPhone(phone)}'));
  assert.ok(accountPage.includes('<PushNotificationSettingsCard />'));
  assert.ok(accountPage.includes('<InAppSoundSettingsCard />'));
  assert.ok(accountPage.includes('gap: 14'));
  assert.ok(screen.includes('<ConfirmModal'));
  assert.ok(screen.includes('title="Вийти з акаунта?"'));
  assert.ok(screen.includes('signOut({ activeShiftHandling: "none" })'));
  assert.ok(accountPage.includes('styles.signOutButton'));
  assert.ok(screen.includes('Завершити поточну сесію логіста.'));
  assert.equal(screen.includes('resetPassword'), false);
  assert.equal(screen.includes('deactivateUser'), false);
});

test('logist resources expose operational driver sections through shared admin presentation', async () => {
  const [
    screen,
    hook,
    model,
    sharedList,
    adminList,
    detailRoute,
    editRoute,
    routeScreens,
    layout,
  ] = await Promise.all([
    read('apps/fleet-mobile/src/features/logist/LogistScreen.tsx'),
    read('apps/fleet-mobile/src/features/logist/useLogistDrivers.ts'),
    read('apps/fleet-mobile/src/features/logist/logistDriversModel.ts'),
    read('apps/fleet-mobile/src/features/admin/AdminUserList.tsx'),
    read('apps/fleet-mobile/src/features/admin/AdminUsersScreen.tsx'),
    read('apps/fleet-mobile/src/app/(app)/logist/resources/drivers/[userId].tsx'),
    read('apps/fleet-mobile/src/app/(app)/logist/resources/drivers/[userId]/edit.tsx'),
    read('apps/fleet-mobile/src/features/admin/AdminRouteScreens.tsx'),
    read('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
  ]);

  assert.ok(sharedList.includes('export function AdminUserRow'));
  assert.ok(adminList.includes('<AdminUserRow'));
  assert.ok(screen.includes('<AdminUserRow'));
  assert.ok(sharedList.includes('avatarInitials'));
  assert.ok(sharedList.includes('Борт: {vehicle.registrationNumber}'));
  assert.ok(sharedList.includes('<AdminUserStatusBadge'));
  assert.ok(sharedList.includes('userChevron'));

  assert.ok(hook.includes("role: 'driver'"));
  assert.ok(hook.includes("status: 'all'"));
  assert.ok(hook.includes('listLogistDrivers'));
  assert.ok(hook.includes('refresh: refreshUsers'));
  assert.ok(!/useAdminVehicles\s*\(/.test(hook));
  assert.ok(screen.includes('useLogistDrivers(resources.vehiclesState)'));
  assert.ok(screen.includes('Promise.all([resources.refresh(), drivers.refresh()])'));
  assert.ok(model.includes("user.role !== 'driver'"));
  assert.ok(model.includes('vehicle.activeShift'));
  assert.ok(model.includes("key: 'on_shift'"));
  assert.ok(model.includes("key: 'off_shift'"));

  assert.ok(screen.includes('label="На зміні"'));
  assert.ok(screen.includes('label="Не на зміні"'));
  assert.ok(screen.includes('scrollToDriverSection'));
  assert.ok(screen.includes('sections={driverSections}'));
  assert.ok(screen.includes('<SectionList'));
  assert.ok(screen.includes('refreshResources'));
  assert.equal(screen.includes('Пошук водіїв'), false);
  assert.equal(screen.includes('Фільтри водіїв'), false);
  assert.equal(screen.includes('Список водіїв буде додано'), false);

  assert.ok(detailRoute.includes('LogistDriverDetailRouteScreen'));
  assert.ok(editRoute.includes('LogistDriverEditRouteScreen'));
  assert.ok(routeScreens.includes('<AdminUserDetailScreen'));
  assert.ok(routeScreens.includes('<AdminEditUserScreen'));
  assert.ok(routeScreens.includes('workspace="logist"'));
  assert.ok(layout.includes('name="logist/resources/drivers/[userId]"'));
  assert.ok(layout.includes('name="logist/resources/drivers/[userId]/edit"'));
});

test('logist work and resources show pull indicators only for manual refreshes', async () => {
  const screen = await read('apps/fleet-mobile/src/features/logist/LogistScreen.tsx');
  const work = screen.slice(screen.indexOf('function LogistWorkPage()'), screen.indexOf('function WorkArchiveFooter('));
  const resources = screen.slice(screen.indexOf('function LogistResourcesPage()'));
  for (const page of [work, resources]) {
    assert.ok(page.includes('const [pullRefreshing, setPullRefreshing] = useState(false)'));
    assert.ok(page.includes('if (pullRefreshInFlightRef.current) return'));
    assert.ok(page.includes('setPullRefreshing(true)'));
    assert.ok(page.includes('finally {\n      pullRefreshInFlightRef.current = false;')
      || page.includes('finally {\n        pullRefreshInFlightRef.current = false;'));
    assert.ok(page.includes('setPullRefreshing(false)'));
    assert.ok(page.includes('refreshing={pullRefreshing}'));
  }
  assert.ok(!work.includes('completedArchive.status === "refreshing"'));
  assert.ok(!work.includes('cancelledArchive.status === "refreshing"'));
  assert.ok(!resources.includes('refreshing={resources.isRefreshing || drivers.isRefreshing}'));
  assert.ok(work.includes('tasks.push(completedArchive.refresh(), cancelledArchive.refresh())'));
  assert.ok(resources.includes('await Promise.all([resources.refresh(), drivers.refresh()])'));
});
