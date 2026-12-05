import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  ADMIN_EVENTS_PAGE_SIZE,
  ADMIN_OVERVIEW_ATTENTION_EVENTS_LIMIT,
  ADMIN_OVERVIEW_RECENT_EVENTS_LIMIT,
  getOverviewAttentionEvents,
  getOverviewRecentEvents,
  getRecentEventsPage,
  getSortedAttentionEvents,
  getSortedRecentEvents,
} from '../src/features/admin/adminOverviewSelectors.ts';
import { getAdminAttentionEventDetailPresentation } from '../src/features/admin/adminAttentionEventPresentation.ts';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(testDirectory, '../../..');
const readRepositoryFile = (path) => readFile(join(repositoryRoot, path), 'utf8');

const createRecentEvent = (id, occurredAt) => ({
  accent: 'green',
  description: `Description ${id}`,
  fallback: 'E',
  icon: { ios: 'person.2', android: 'group', web: 'group' },
  id,
  occurredAt,
  time: occurredAt.slice(11, 16),
  title: `Event ${id}`,
});

const createAttentionEvent = (id, occurredAt, severity = 'warning') => ({
  badge: severity === 'danger' ? 'Ремонт' : 'Прострочено',
  description: `Attention ${id}`,
  elapsed: occurredAt.slice(11, 16),
  id,
  occurredAt,
  severity,
  targetId: `target-${id}`,
  targetType: severity === 'danger' ? 'vehicle' : 'order',
  title: `Attention ${id}`,
});

test('admin overview is service-driven and supports loading, retry and pull-to-refresh', async () => {
  const [screen, hook, composition, feedback] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/useAdminOverview.ts'),
    readRepositoryFile('apps/fleet-mobile/src/services/composition/createAppServices.ts'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminOverviewFeedback.tsx'),
  ]);

  assert.ok(screen.includes('useAdminOverview(adminOverviewService, true, activeTabIndex === 0)'));
  assert.ok(screen.includes('<RefreshControl'));
  assert.ok(screen.includes("refreshing={overviewStatus === 'refreshing'}"));
  assert.ok(feedback.includes('Завантажуємо стан системи…'));
  assert.ok(feedback.includes('Не вдалося завантажити огляд'));
  assert.ok(screen.includes('Подій, що потребують уваги, немає.'));
  assert.ok(hook.includes('service.getOverview()'));
  assert.ok(hook.includes("load('refreshing')"));
  assert.ok(hook.includes('service.subscribe?.'));
  assert.ok(hook.includes('service.pollingIntervalMs'));
  assert.ok(hook.includes("AppState.currentState === 'active'"));
  assert.ok(hook.includes('useFocusEffect('));
  assert.ok(
    composition.includes('adminOverviewService: new HttpAdminOverviewService('),
  );
  assert.ok(composition.includes('adminRecentEventsJournal'));
  assert.ok(composition.includes('adminOverviewService: scenario.adminOverviewService'));
});

test('admin overview returns to its real top edge after switching pager tabs', async () => {
  const screen = await readRepositoryFile(
    'apps/fleet-mobile/src/features/admin/AdminScreen.tsx',
  );

  assert.ok(screen.includes('const overviewScrollRef = useRef<ScrollView>(null)'));
  assert.ok(screen.includes('const resetOverviewScrollPosition = useCallback'));
  assert.ok(screen.includes('overviewScrollRef.current?.scrollTo({ animated: false, y: 0 })'));
  assert.ok(screen.includes('alwaysBounceVertical={false}'));
  assert.equal(
    (screen.match(/automaticallyAdjustContentInsets=\{false\}/g) ?? []).length,
    2,
  );
  assert.equal(
    (screen.match(/contentInsetAdjustmentBehavior="never"/g) ?? []).length,
    2,
  );
  assert.ok(screen.includes('directionalLockEnabled'));
  assert.ok(screen.includes("ADMIN_TABS[index].key === 'overview'"));
  assert.ok(screen.includes('useFocusEffect('));
  assert.ok(screen.includes("const overviewRefresh = dirty.has('overview')"));
  assert.ok(screen.includes('void overviewRefresh.finally('));
  assert.ok(screen.includes('APP_PAGE_TRANSITION_DURATION_MS + 16'));
  assert.ok(screen.includes('activeTabIndexRef.current === 0'));
});

test('admin overview recent events selector limits the preview without mutating the source', () => {
  for (const count of [0, 3, 5, 6, 10]) {
    const events = Array.from({ length: count }, (_, index) =>
      createRecentEvent(
        `event-${index}`,
        `2026-07-23T${String(index).padStart(2, '0')}:00:00.000Z`,
      ),
    );
    const originalOrder = events.map((event) => event.id);
    const preview = getOverviewRecentEvents(events);

    assert.equal(
      preview.length,
      Math.min(count, ADMIN_OVERVIEW_RECENT_EVENTS_LIMIT),
    );
    assert.deepEqual(events.map((event) => event.id), originalOrder);
  }
});

test('admin overview keeps review-only event cards on the full events page', () => {
  const previewEvent = createRecentEvent('preview', '2026-07-23T10:00:00.000Z');
  const fullOnlyEvent = {
    ...createRecentEvent('full-only', '2026-07-23T11:00:00.000Z'),
    showInOverview: false,
  };

  assert.deepEqual(
    getOverviewRecentEvents([previewEvent, fullOnlyEvent]).map((event) => event.id),
    ['preview'],
  );
  assert.deepEqual(
    getSortedRecentEvents([previewEvent, fullOnlyEvent]).map((event) => event.id),
    ['full-only', 'preview'],
  );
});

test('admin overview recent events selector keeps newest available events first', () => {
  const events = [
    createRecentEvent('oldest', '2026-07-23T08:00:00.000Z'),
    createRecentEvent('newest', '2026-07-23T12:00:00.000Z'),
    createRecentEvent('middle', '2026-07-23T10:00:00.000Z'),
    createRecentEvent('second-newest', '2026-07-23T11:00:00.000Z'),
    createRecentEvent('second-oldest', '2026-07-23T09:00:00.000Z'),
    createRecentEvent('extra-old', '2026-07-23T07:00:00.000Z'),
  ];

  assert.deepEqual(
    getOverviewRecentEvents(events).map((event) => event.id),
    ['newest', 'second-newest', 'middle', 'second-oldest', 'oldest', 'extra-old'],
  );
  assert.deepEqual(
    getSortedRecentEvents(events).map((event) => event.id),
    ['newest', 'second-newest', 'middle', 'second-oldest', 'oldest', 'extra-old'],
  );
});

test('admin all events pagination reveals sorted cards in batches of twenty', () => {
  const events = Array.from({ length: 45 }, (_, index) =>
    createRecentEvent(
      `event-${index}`,
      new Date(Date.UTC(2026, 6, 23, 0, index)).toISOString(),
    ),
  );

  assert.equal(ADMIN_EVENTS_PAGE_SIZE, 20);
  assert.equal(getRecentEventsPage(events, 1).length, 20);
  assert.equal(getRecentEventsPage(events, 2).length, 40);
  assert.equal(getRecentEventsPage(events, 3).length, 45);
  assert.equal(getRecentEventsPage(events, 1)[0]?.id, 'event-44');
});

test('admin overview attention selector limits the preview without mutating the source', () => {
  for (const count of [0, 1, 3, 4, 10]) {
    const events = Array.from({ length: count }, (_, index) =>
      createAttentionEvent(
        `attention-${index}`,
        `2026-07-23T${String(index).padStart(2, '0')}:00:00.000Z`,
        index % 2 === 0 ? 'warning' : 'danger',
      ),
    );
    const originalOrder = events.map((event) => event.id);
    const preview = getOverviewAttentionEvents(events);

    assert.equal(
      preview.length,
      Math.min(count, ADMIN_OVERVIEW_ATTENTION_EVENTS_LIMIT),
    );
    assert.deepEqual(events.map((event) => event.id), originalOrder);
  }
});

test('admin overview attention selector keeps severity priority and newest order', () => {
  const events = [
    createAttentionEvent('warning-newest', '2026-07-23T12:00:00.000Z', 'warning'),
    createAttentionEvent('danger-oldest', '2026-07-23T08:00:00.000Z', 'danger'),
    createAttentionEvent('danger-newest', '2026-07-23T11:00:00.000Z', 'danger'),
    createAttentionEvent('warning-oldest', '2026-07-23T07:00:00.000Z', 'warning'),
  ];

  assert.deepEqual(
    getOverviewAttentionEvents(events).map((event) => event.id),
    ['danger-newest', 'danger-oldest', 'warning-newest'],
  );
  assert.deepEqual(
    getSortedAttentionEvents(events).map((event) => event.id),
    ['danger-newest', 'danger-oldest', 'warning-newest', 'warning-oldest'],
  );
});

test('admin attention event detail presentation uses event metadata without duplicate repair labels', () => {
  const presentation = getAdminAttentionEventDetailPresentation({
    actorName: 'Олег Петренко',
    actorRole: 'Водій',
    badge: 'Ремонт',
    comment: 'ДТП',
    description: 'ДТП: ДТП',
    driver: { fullName: 'Олег Петренко' },
    elapsed: '10 хв',
    id: 'attention-vehicle',
    occurredAt: '2026-07-23T08:00:00.000Z',
    severity: 'danger',
    targetId: 'vehicle-real-id',
    targetType: 'vehicle',
    title: 'Борт AA 8899 PP',
    updatedAt: '2026-07-23T08:05:00.000Z',
    vehicle: {
      name: 'Mercedes Sprinter',
      registrationNumber: 'AA 8899 PP',
    },
  });

  assert.equal(presentation.title, 'Борт AA 8899 PP');
  assert.equal(presentation.subtitle, 'Тимчасово недоступний');
  assert.equal(presentation.problem, 'ДТП');
  assert.equal(presentation.repairReasonText, 'ДТП');
  assert.equal(presentation.comment, null);
  assert.equal(presentation.actorRoleText, 'Водій');
  assert.equal(presentation.statusSetByText, 'Водій');
  assert.equal(presentation.driverName, 'Олег Петренко');
  assert.equal(presentation.vehicleId, 'vehicle-real-id');
});

test('admin attention event detail presentation preserves meaningful custom comments', () => {
  const presentation = getAdminAttentionEventDetailPresentation({
    badge: 'Ремонт',
    comment: 'Сторонній шум після прогріву',
    description: 'Двигатель: Двигун',
    elapsed: '12 хв',
    id: 'attention-engine',
    occurredAt: '2026-07-23T08:10:00.000Z',
    problem: 'Двигун',
    severity: 'danger',
    targetId: 'vehicle-engine',
    targetType: 'vehicle',
    title: 'Борт AA 1020 BK',
  });

  assert.equal(presentation.problem, 'Двигун');
  assert.equal(presentation.comment, 'Сторонній шум після прогріву');
});

test('admin overview links all recent events to the nested admin events route once per transition', async () => {
  const screen = await readRepositoryFile(
    'apps/fleet-mobile/src/features/admin/AdminScreen.tsx',
  );

  assert.ok(screen.includes('getOverviewRecentEvents(model.recentEvents)'));
  assert.ok(screen.includes("router.push('/(app)/admin/events')"));
  assert.ok(screen.includes('const isOpeningAllEventsRef = useRef(false)'));
  assert.ok(screen.includes('if (isOpeningAllEventsRef.current)'));
  assert.ok(screen.includes('APP_PAGE_TRANSITION_DURATION_MS'));
  assert.ok(screen.includes('AdminRecentEventRow'));
  assert.ok(screen.includes('model.metrics.map'));
  assert.ok(screen.includes('overviewAttentionEvents.map'));
});

test('admin overview links attention events to a separate nested route once per transition', async () => {
  const screen = await readRepositoryFile(
    'apps/fleet-mobile/src/features/admin/AdminScreen.tsx',
  );

  assert.ok(screen.includes('getOverviewAttentionEvents(model.attentionEvents)'));
  assert.ok(screen.includes("router.push('/(app)/admin/attention-events')"));
  assert.ok(screen.includes('const isOpeningAttentionEventsRef = useRef(false)'));
  assert.ok(screen.includes('if (isOpeningAttentionEventsRef.current)'));
  assert.ok(screen.includes('Переглянути всі події, що потребують уваги'));
  assert.ok(screen.includes('Переглянути всі останні події'));
  assert.ok(screen.includes('<AdminAttentionEventRow'));
  assert.ok(screen.includes('<AdminRecentEventRow'));
  assert.equal(
    screen.includes('[...model.recentEvents, ...model.attentionEvents]'),
    false,
  );
});

test('admin attention event detail modal is shared by overview and full attention screen', async () => {
  const [adminScreen, attentionScreen, modal, presentation] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminScreen.tsx'),
    readRepositoryFile(
      'apps/fleet-mobile/src/features/admin/AdminAttentionEventsScreen.tsx',
    ),
    readRepositoryFile(
      'apps/fleet-mobile/src/features/admin/AdminAttentionEventDetailModal.tsx',
    ),
    readRepositoryFile(
      'apps/fleet-mobile/src/features/admin/adminAttentionEventPresentation.ts',
    ),
  ]);

  assert.ok(adminScreen.includes('<AdminAttentionEventDetailModal'));
  assert.ok(attentionScreen.includes('<AdminAttentionEventDetailModal'));
  assert.ok(attentionScreen.includes('onPress={() => openEventModal(item)}'));
  assert.ok(modal.includes('DriverModal'));
  assert.ok(modal.includes('Причина ремонту'));
  assert.ok(modal.includes('Статус встановив'));
  assert.ok(modal.includes('Перейти до борта'));
  assert.ok(modal.includes('Зрозуміло'));
  assert.ok(modal.includes('onOpenVehicle(presentation.vehicleId)'));
  assert.ok(presentation.includes('formatStoredBreakdownDescription'));
  assert.equal(modal.includes('getVehicle('), false);
});

test('admin attention event vehicle navigation uses target id instead of registration number', async () => {
  const [adminScreen, attentionScreen, presentation] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminScreen.tsx'),
    readRepositoryFile(
      'apps/fleet-mobile/src/features/admin/AdminAttentionEventsScreen.tsx',
    ),
    readRepositoryFile(
      'apps/fleet-mobile/src/features/admin/adminAttentionEventPresentation.ts',
    ),
  ]);

  assert.ok(presentation.includes("event.targetType === 'vehicle' ? event.targetId : null"));
  assert.ok(adminScreen.includes('useLocalSearchParams'));
  assert.ok(adminScreen.includes('openVehicleId'));
  assert.ok(adminScreen.includes('openAdminVehicle(vehicleId)'));
  assert.ok(attentionScreen.includes('router.push(`/(app)/admin/vehicles/${vehicleId}`)'));
  assert.equal(attentionScreen.includes('registrationNumber'), false);
});

test('admin nested pages use the same protected native stack transition as order details', async () => {
  const [layout, routeScreens, adminScreen] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
    readRepositoryFile(
      'apps/fleet-mobile/src/features/admin/AdminRouteScreens.tsx',
    ),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminScreen.tsx'),
  ]);

  assert.ok(layout.includes('...APP_SCREEN_TRANSITION_OPTIONS'));
  assert.ok(layout.includes('<Stack.Screen name="admin/people/[userId]" />'));
  assert.ok(layout.includes('<Stack.Screen name="admin/vehicles/[vehicleId]" />'));
  assert.ok(layout.includes('name="admin/people/[userId]/edit"'));
  assert.ok(layout.includes('name="admin/vehicles/[vehicleId]/edit"'));
  assert.ok(routeScreens.includes("<SafeAreaView edges={['top']}"));
  assert.ok(routeScreens.includes('router.canGoBack()'));
  assert.ok(routeScreens.includes("addTransitionEndListener('transitionEnd'"));
  assert.ok(routeScreens.includes('APP_PAGE_TRANSITION_DURATION_MS + 80'));
  assert.ok(routeScreens.includes('isTransitionComplete ?'));
  assert.ok(routeScreens.includes("deferUntilTransition={config.apiMode === 'http'}"));
  assert.ok(routeScreens.includes('`/(app)/admin/people/${assignedUserId}`'));
  assert.ok(adminScreen.includes('router.push(`/(app)/admin/people/${userId}`)'));
  assert.ok(adminScreen.includes('router.push(`/(app)/admin/vehicles/${vehicleId}`)'));
});

test('admin all events route paginates persistent history and keeps the mock preview fallback', async () => {
  const [route, screen, layout, row] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/app/(app)/admin/events.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminEventsScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminRecentEventRow.tsx'),
  ]);

  assert.ok(route.includes('AdminEventsScreen as default'));
  assert.ok(screen.includes('Всі події'));
  assert.match(screen, /useAdminOverview\(\s*adminOverviewService,\s*!adminOverviewService\.listRecentEventsPage,/);
  assert.ok(screen.includes('getRecentEventsPage(model.recentEvents, page)'));
  assert.ok(screen.includes('usePersistedAdminEvents(adminOverviewService)'));
  assert.ok(screen.includes('listRecentEventsPage'));
  assert.ok(screen.includes('cursor: state.nextCursor'));
  assert.ok(screen.includes('appendUniqueEvents'));
  assert.equal(screen.includes('getOverviewRecentEvents'), false);
  assert.ok(screen.includes('<FlatList'));
  assert.ok(screen.includes('initialNumToRender={ADMIN_EVENTS_PAGE_SIZE}'));
  assert.ok(screen.includes('maxToRenderPerBatch={ADMIN_EVENTS_PAGE_SIZE}'));
  assert.ok(screen.includes('onEndReached={loadMore}'));
  assert.ok(screen.includes('isLoadingMoreRef.current'));
  assert.ok(screen.includes('Показати ще 20'));
  assert.ok(screen.includes('keyExtractor={(event) => event.id}'));
  assert.ok(screen.includes('<AdminRecentEventRow'));
  assert.ok(screen.includes('const openEventTarget'));
  assert.ok(screen.includes('router.push(`/(app)/admin/orders/${event.targetId}`)'));
  assert.ok(screen.includes('router.push(`/(app)/admin/vehicles/${event.targetId}`)'));
  assert.ok(screen.includes('router.push(`/(app)/admin/people/${event.targetId}`)'));
  assert.ok(screen.includes('? () => openEventTarget(item)'));
  assert.ok(screen.includes('Подій поки немає'));
  assert.ok(screen.includes('Нові події з’являться тут після змін у системі.'));
  assert.ok(screen.includes('<AdminOverviewStateCard'));
  assert.ok(screen.includes('<AdminOverviewRefreshError'));
  assert.ok(screen.includes('<RefreshControl'));
  assert.ok(screen.includes('router.canGoBack()'));
  assert.ok(screen.includes("router.replace('/(app)/admin')"));
  assert.ok(row.includes('export function AdminRecentEventRow'));
  assert.ok(layout.includes('<Stack.Screen name="admin/events" />'));
  assert.ok(layout.includes("expectedScreen === 'admin'"));
  assert.ok(layout.includes("segments.includes('admin')"));
});

test('admin attention events route shows only full attention data and reuses overview states', async () => {
  const [route, screen, layout, row] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/app/(app)/admin/attention-events.tsx'),
    readRepositoryFile(
      'apps/fleet-mobile/src/features/admin/AdminAttentionEventsScreen.tsx',
    ),
    readRepositoryFile('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminAttentionEventRow.tsx'),
  ]);

  assert.ok(route.includes('AdminAttentionEventsScreen as default'));
  assert.ok(screen.includes('Потребують уваги'));
  assert.ok(screen.includes('useAdminOverview(adminOverviewService)'));
  assert.ok(screen.includes('getSortedAttentionEvents(model.attentionEvents)'));
  assert.equal(screen.includes('getOverviewAttentionEvents'), false);
  assert.equal(screen.includes('recentEvents'), false);
  assert.ok(screen.includes('<FlatList'));
  assert.ok(screen.includes('keyExtractor={(event) => event.id}'));
  assert.ok(screen.includes('<AdminAttentionEventRow'));
  assert.ok(screen.includes('Немає подій, що потребують уваги'));
  assert.ok(screen.includes('Критичні та важливі події з’являться тут'));
  assert.ok(screen.includes('<AdminOverviewStateCard'));
  assert.ok(screen.includes('<AdminOverviewRefreshError'));
  assert.ok(screen.includes('<RefreshControl'));
  assert.ok(screen.includes('router.canGoBack()'));
  assert.ok(screen.includes("router.replace('/(app)/admin')"));
  assert.ok(row.includes('export function AdminAttentionEventRow'));
  assert.ok(row.includes('onPress?: () => void'));
  assert.ok(layout.includes('<Stack.Screen name="admin/attention-events" />'));
  assert.ok(layout.includes("expectedScreen === 'admin'"));
  assert.ok(layout.includes("segments.includes('admin')"));
});
