import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  ADMIN_OVERVIEW_ATTENTION_EVENTS_LIMIT,
  ADMIN_OVERVIEW_RECENT_EVENTS_LIMIT,
  getOverviewAttentionEvents,
  getOverviewRecentEvents,
  getSortedAttentionEvents,
  getSortedRecentEvents,
} from '../src/features/admin/adminOverviewSelectors.ts';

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

  assert.ok(screen.includes('useAdminOverview(adminOverviewService)'));
  assert.ok(screen.includes('<RefreshControl'));
  assert.ok(screen.includes("refreshing={overviewStatus === 'refreshing'}"));
  assert.ok(feedback.includes('Завантажуємо стан системи…'));
  assert.ok(feedback.includes('Не вдалося завантажити огляд'));
  assert.ok(screen.includes('Подій, що потребують уваги, немає.'));
  assert.ok(hook.includes('service.getOverview()'));
  assert.ok(hook.includes("load('refreshing')"));
  assert.ok(
    composition.includes(
      'adminOverviewService: new HttpAdminOverviewService(authenticatedApiTransport)',
    ),
  );
  assert.ok(composition.includes('adminOverviewService: mockAdminOverviewService'));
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

test('admin overview recent events selector shows the newest five events first', () => {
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
    ['newest', 'second-newest', 'middle', 'second-oldest', 'oldest'],
  );
  assert.deepEqual(
    getSortedRecentEvents(events).map((event) => event.id),
    ['newest', 'second-newest', 'middle', 'second-oldest', 'oldest', 'extra-old'],
  );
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

test('admin all events route shows the full sorted list and reuses overview states', async () => {
  const [route, screen, layout, row] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/app/(app)/admin/events.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminEventsScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/admin/AdminRecentEventRow.tsx'),
  ]);

  assert.ok(route.includes('AdminEventsScreen as default'));
  assert.ok(screen.includes('Всі події'));
  assert.ok(screen.includes('useAdminOverview(adminOverviewService)'));
  assert.ok(screen.includes('getSortedRecentEvents(model.recentEvents)'));
  assert.equal(screen.includes('getOverviewRecentEvents'), false);
  assert.ok(screen.includes('<FlatList'));
  assert.ok(screen.includes('keyExtractor={(event) => event.id}'));
  assert.ok(screen.includes('<AdminRecentEventRow'));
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
