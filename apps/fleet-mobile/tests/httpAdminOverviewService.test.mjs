import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError } from '@project-fleet/api-client';

import { HttpAdminOverviewService } from '../src/services/admin/httpAdminOverviewService.ts';
import { mockAdminOverview } from '../src/features/admin/adminOverviewModel.ts';
import {
  InMemoryAdminRecentEventsJournal,
  userEventVisual,
} from '../src/services/admin/adminRecentEventsJournal.ts';

class FakeTransport {
  constructor(response) {
    this.response = response;
    this.requests = [];
  }

  async request(input) {
    this.requests.push(input);
    if (this.response instanceof Error) {
      throw this.response;
    }
    return this.response;
  }
}

const overview = {
  attentionEvents: [
    {
      badge: 'Ремонт',
      description: 'Потрібен ремонт обладнання',
      id: 'attention-1',
      occurredAt: '2026-07-23T08:00:00.000Z',
      severity: 'danger',
      targetId: 'vehicle-1',
      targetType: 'vehicle',
      title: 'Борт AA 8899 PP',
    },
    {
      badge: 'Прострочено',
      description: 'Час подачі прострочено',
      id: 'attention-2',
      occurredAt: '2026-07-23T08:05:00.000Z',
      severity: 'warning',
      targetId: 'order-1',
      targetType: 'order',
      title: 'Замовлення №276',
    },
  ],
  calculatedAt: '2026-07-23T10:00:00.000Z',
  metrics: {
    activeOrders: { current: 8 },
    attentionItems: { current: 1 },
    availableVehicles: { current: 5, total: 9 },
    driversOnShift: { current: 3, total: 7 },
  },
  recentEvents: [
    {
      description: 'Додано Олега Петрова (Водій)',
      id: 'event-1',
      occurredAt: '2026-07-23T09:45:00.000Z',
      title: 'Новий користувач',
      type: 'USER_CREATED',
    },
    {
      description: 'Борт повернуто в роботу',
      id: 'event-2',
      occurredAt: '2026-07-23T09:40:00.000Z',
      title: 'Ремонт завершено',
      type: 'VEHICLE_RESTORED',
    },
  ],
};

test('HTTP admin overview adapter maps current driver metrics and real backend events', async () => {
  const transport = new FakeTransport(overview);
  const service = new HttpAdminOverviewService(transport);

  const result = await service.getOverview();

  assert.equal(service.pollingIntervalMs, 2_000);

  assert.deepEqual(transport.requests, [
    {
      authenticated: true,
      method: 'GET',
      path: '/api/v1/admin/overview',
    },
  ]);
  assert.deepEqual(result.metrics.map(({ current, label, total }) => ({ current, label, total })), [
    { current: 3, label: 'Водії у зміні', total: 7 },
    { current: 5, label: 'Вільні авто', total: 9 },
    { current: 8, label: 'Активні замовлення', total: undefined },
    { current: 1, label: 'Проблемні ситуації', total: undefined },
  ]);
  assert.equal(result.attentionEvents[0].targetType, 'vehicle');
  assert.equal(result.attentionEvents[0].targetId, 'vehicle-1');
  assert.equal(result.attentionEvents[0].occurredAt, '2026-07-23T08:00:00.000Z');
  assert.equal(result.attentionEvents[0].severity, 'danger');
  assert.equal(result.attentionEvents[1].targetType, 'order');
  assert.equal(result.recentEvents[0].accent, 'green');
  assert.equal(result.recentEvents[0].occurredAt, '2026-07-23T09:45:00.000Z');
  assert.equal(result.recentEvents[0].title, 'Користувача створено');
  assert.equal(result.recentEvents[0].description, 'Олега Петрова · Водій');
  assert.equal(result.recentEvents[1].accent, 'blue');
});

test('HTTP admin overview invalidates immediately when a local event is recorded', () => {
  const recentEvents = new InMemoryAdminRecentEventsJournal();
  const service = new HttpAdminOverviewService(new FakeTransport(overview), recentEvents);
  let invalidations = 0;
  const unsubscribe = service.subscribe(() => {
    invalidations += 1;
  });

  recentEvents.record({
    ...userEventVisual,
    description: 'Олег Петренко · Водій',
    title: 'Користувача створено',
  });
  assert.equal(invalidations, 1);

  unsubscribe();
  recentEvents.record({
    ...userEventVisual,
    description: 'Марія Коваль · Логіст',
    title: 'Користувача створено',
  });
  assert.equal(invalidations, 1);
});

test('admin overview keeps one clickable status event for executor assignment', async () => {
  const transport = new FakeTransport({
    ...overview,
    recentEvents: [
      {
        description: 'order.status_changed',
        details: {
          actor: { fullName: 'Марія Коваль', role: 'logist' },
          after: { status: 'assigned' },
          before: { status: 'waiting_logist' },
          targetOrder: { publicNumber: 'PF-2026-01247' },
        },
        id: 'order-assigned-event',
        occurredAt: '2026-07-23T09:46:00.000Z',
        targetId: 'order-1247',
        targetType: 'order',
        title: 'order.status_changed',
        type: 'order.status_changed',
      },
    ],
  });

  const result = await new HttpAdminOverviewService(transport).getOverview();

  assert.deepEqual(result.recentEvents[0], {
    accent: 'blue',
    description: '№PF-2026-01247 · Логіст: Марія Коваль · waiting_logist → assigned',
    fallback: '↔',
    icon: { ios: 'arrow.triangle.2.circlepath', android: 'sync_alt', web: 'sync_alt' },
    id: 'order-assigned-event',
    occurredAt: '2026-07-23T09:46:00.000Z',
    targetId: 'order-1247',
    targetType: 'order',
    time: '12:46',
    title: 'Статус замовлення змінено',
  });
});

test('mock admin overview shows all dispatcher order event variants with order navigation', () => {
  const orderEvents = mockAdminOverview.recentEvents.filter(
    (event) => event.targetType === 'order',
  );

  assert.deepEqual(
    orderEvents.map(({ title }) => title),
    [
      'Статус замовлення змінено',
      'Статус замовлення змінено',
      'Дані замовлення оновлено',
      'Створено замовлення',
      'Статус замовлення змінено',
      'Статус замовлення змінено',
    ],
  );
  assert.ok(orderEvents.every((event) => Boolean(event.targetId)));
});

test('HTTP admin overview prefers a rich local business event over a generic server duplicate', async () => {
  const occurredAt = new Date().toISOString();
  const transport = new FakeTransport({
    ...overview,
    recentEvents: [
      {
        description: 'Користувача додано до системи',
        id: 'server-user-created',
        occurredAt,
        title: 'Користувача створено',
        type: 'user.created',
      },
    ],
  });
  const recentEvents = new InMemoryAdminRecentEventsJournal();
  recentEvents.record({
    ...userEventVisual,
    description: 'Олег Петренко · Водій',
    occurredAt,
    title: 'Користувача створено',
  });
  const service = new HttpAdminOverviewService(transport, recentEvents);

  const result = await service.getOverview();

  assert.equal(result.recentEvents.length, 1);
  assert.equal(result.recentEvents[0].title, 'Користувача створено');
  assert.equal(result.recentEvents[0].description, 'Олег Петренко · Водій');
});

test('HTTP admin overview adapter keeps attention metadata for detail modal without extra requests', async () => {
  const transport = new FakeTransport({
    ...overview,
    attentionEvents: [
      {
        badge: 'Ремонт',
        description: 'ДТП: ДТП',
        details: {
          actor: { fullName: 'Адміністратор', role: 'admin' },
          comment: 'ДТП',
          driver: { fullName: 'Олег Петренко' },
          reasonCode: 'accident',
          updatedAt: '2026-07-23T08:08:00.000Z',
          vehicle: {
            name: 'Mercedes Sprinter',
            registrationNumber: 'AA 8899 PP',
          },
        },
        id: 'attention-breakdown',
        occurredAt: '2026-07-23T08:00:00.000Z',
        severity: 'danger',
        targetId: 'vehicle-real-id',
        targetType: 'vehicle',
        title: 'Подія автопарку',
      },
    ],
  });
  const service = new HttpAdminOverviewService(transport);

  const result = await service.getOverview();

  assert.equal(transport.requests.length, 1);
  assert.deepEqual(result.attentionEvents[0].vehicle, {
    name: 'Mercedes Sprinter',
    registrationNumber: 'AA 8899 PP',
  });
  assert.deepEqual(result.attentionEvents[0].driver, {
    fullName: 'Олег Петренко',
  });
  assert.equal(result.attentionEvents[0].problem, 'ДТП');
  assert.equal(result.attentionEvents[0].comment, 'ДТП');
  assert.equal(result.attentionEvents[0].actorName, 'Адміністратор');
  assert.equal(result.attentionEvents[0].actorRole, 'Адміністратор');
  assert.equal(result.attentionEvents[0].updatedAt, '2026-07-23T08:08:00.000Z');
  assert.equal(result.attentionEvents[0].targetId, 'vehicle-real-id');
});

test('HTTP admin overview adapter infers driver as breakdown status author from reported driver metadata', async () => {
  const transport = new FakeTransport({
    ...overview,
    attentionEvents: [
      {
        badge: 'Ремонт',
        description: 'Колесо: пробите колесо',
        details: {
          reportedByDriver: { fullName: 'Олег Петренко' },
          reasonCode: 'wheel',
          vehicle: {
            name: 'Mercedes Sprinter',
            registrationNumber: 'AA 1020 BK',
          },
        },
        id: 'attention-driver-breakdown',
        occurredAt: '2026-07-23T08:00:00.000Z',
        severity: 'danger',
        targetId: 'vehicle-real-id',
        targetType: 'vehicle',
        title: 'Подія автопарку',
      },
    ],
  });
  const service = new HttpAdminOverviewService(transport);

  const result = await service.getOverview();

  assert.equal(result.attentionEvents[0].actorName, 'Олег Петренко');
  assert.equal(result.attentionEvents[0].actorRole, 'Водій');
  assert.equal(result.attentionEvents[0].problem, 'Колесо');
});

test('HTTP admin overview adapter hides incomplete raw backend vehicle events', async () => {
  const transport = new FakeTransport({
    ...overview,
    recentEvents: [
      {
        description: 'vehicle.breakdown',
        id: 'event-breakdown',
        occurredAt: '2026-07-23T09:50:00.000Z',
        title: 'Подія автопарку',
        type: 'vehicle.breakdown',
      },
    ],
  });
  const service = new HttpAdminOverviewService(transport);

  const result = await service.getOverview();

  assert.equal(result.recentEvents.length, 0);
});

test('HTTP admin overview adapter enriches user events from event metadata', async () => {
  const transport = new FakeTransport({
    ...overview,
    recentEvents: [
      {
        description: 'USER_ROLE_CHANGED',
        details: {
          after: { role: 'logist' },
          before: { role: 'driver' },
          targetUser: { fullName: 'Іван Петренко', role: 'logist' },
        },
        id: 'event-user-role',
        occurredAt: '2026-07-23T09:55:00.000Z',
        title: 'Зміна користувача',
        type: 'USER_ROLE_CHANGED',
      },
      {
        description: 'Дані користувача оновлено',
        details: {
          changedFields: ['phone', 'passwordHash'],
          targetUser: { fullName: 'Олег Петренко', role: 'driver' },
        },
        id: 'event-user-phone',
        occurredAt: '2026-07-23T09:50:00.000Z',
        title: 'Подія користувача',
        type: 'USER_UPDATED',
      },
    ],
  });
  const service = new HttpAdminOverviewService(transport);

  const result = await service.getOverview();

  assert.equal(result.recentEvents[0].title, 'Змінено роль користувача');
  assert.equal(result.recentEvents[0].description, 'Іван Петренко · Водій → Логіст');
  assert.equal(result.recentEvents[1].title, 'Оновлено дані користувача');
  assert.equal(
    result.recentEvents[1].description,
    'Олег Петренко · Змінено номер телефону',
  );
  assert.equal(result.recentEvents[1].description.includes('password'), false);
  assert.equal(result.recentEvents[0].description.includes('driver'), false);
});

test('HTTP admin overview adapter humanizes user roles and removes adjacent duplicate events', async () => {
  const occurredAt = '2026-07-28T20:30:00.000Z';
  const transport = new FakeTransport({
    ...overview,
    recentEvents: [
      {
        description: 'Test Driver 4 · driver · Test Admin',
        details: {
          targetUser: { fullName: 'Test Driver 4', role: 'driver' },
        },
        id: 'user-created',
        occurredAt,
        title: 'Користувача створено',
        type: 'user.created',
      },
      {
        description: 'Mercedes · AA 2222 AA · Test Driver 4',
        id: 'shift-ended-one',
        occurredAt,
        title: 'Зміну завершено',
        type: 'shift.ended',
      },
      {
        description: 'Mercedes · AA 2222 AA · Test Driver 4',
        id: 'shift-ended-two',
        occurredAt: '2026-07-28T20:30:01.000Z',
        title: 'Зміну завершено',
        type: 'shift.ended',
      },
    ],
  });
  const service = new HttpAdminOverviewService(transport);

  const result = await service.getOverview();

  assert.equal(result.recentEvents.length, 2);
  assert.equal(result.recentEvents[0].title, 'Зміну завершено');
  assert.equal(result.recentEvents[0].description, 'Mercedes · AA 2222 AA · Test Driver 4');
  assert.equal(result.recentEvents[1].description, 'Test Driver 4 · Водій');
});

test('HTTP admin overview adapter enriches vehicle and shift events from snapshots', async () => {
  const transport = new FakeTransport({
    ...overview,
    recentEvents: [
      {
        description: 'vehicle.breakdown',
        details: {
          reasonCode: 'accident',
          vehicle: {
            name: 'Mercedes Sprinter',
            registrationNumber: 'AA 1020 BK',
          },
        },
        id: 'event-vehicle-breakdown',
        occurredAt: '2026-07-23T09:55:00.000Z',
        title: 'Подія автопарку',
        type: 'vehicle.breakdown',
      },
      {
        description: 'vehicle.updated',
        details: {
          after: { serviceClass: 'vip' },
          before: { serviceClass: 'standard' },
          vehicle: {
            name: 'Cadillac Escalade',
            registrationNumber: 'AA 3344 MP',
          },
        },
        id: 'event-vehicle-updated',
        occurredAt: '2026-07-23T09:50:00.000Z',
        title: 'Подія автопарку',
        type: 'vehicle.updated',
      },
      {
        description: 'shift.started',
        details: {
          driver: { fullName: 'Олег Петренко' },
          vehicle: {
            name: 'Renault Trafic',
            registrationNumber: 'AA 5566 OC',
          },
        },
        id: 'event-shift-started',
        occurredAt: '2026-07-23T09:45:00.000Z',
        title: 'shift.started',
        type: 'shift.started',
      },
    ],
  });
  const service = new HttpAdminOverviewService(transport);

  const result = await service.getOverview();

  assert.equal(result.recentEvents[0].title, 'Борт переведено в ремонт');
  assert.equal(
    result.recentEvents[0].description,
    'AA 1020 BK · ДТП',
  );
  assert.equal(result.recentEvents[0].description.includes('vehicle.breakdown'), false);
  assert.equal(result.recentEvents[1].title, 'Борт оновлено');
  assert.equal(
    result.recentEvents[1].description,
    'AA 3344 MP · Змінено Стандартний → VIP',
  );
  assert.equal(result.recentEvents[2].title, 'Зміну розпочато');
  assert.equal(
    result.recentEvents[2].description,
    'Олег Петренко · AA 5566 OC',
  );
  assert.equal(transport.requests.length, 1);
});

test('HTTP admin overview adapter filters technical and incomplete business events', async () => {
  const transport = new FakeTransport({
    ...overview,
    recentEvents: [
      {
        description: 'auth.login_succeeded',
        id: 'event-login',
        occurredAt: '2026-07-23T09:55:00.000Z',
        title: 'auth.login_succeeded',
        type: 'auth.login_succeeded',
      },
      {
        description: 'device heartbeat',
        id: 'event-heartbeat',
        occurredAt: '2026-07-23T09:54:00.000Z',
        title: 'activity.updated',
        type: 'device.heartbeat',
      },
      {
        description: 'vehicle.updated',
        id: 'event-partial',
        occurredAt: '2026-07-23T09:50:00.000Z',
        title: 'Подія автопарку',
        type: 'vehicle.updated',
      },
    ],
  });
  const service = new HttpAdminOverviewService(transport);

  const result = await service.getOverview();

  assert.equal(result.recentEvents.length, 0);
});

test('HTTP admin overview adapter keeps first-login password events but hides ordinary auth logins', async () => {
  const transport = new FakeTransport({
    ...overview,
    recentEvents: [
      {
        description: 'auth.login_succeeded',
        id: 'event-login',
        occurredAt: '2026-07-23T09:58:00.000Z',
        title: 'auth.login_succeeded',
        type: 'auth.login_succeeded',
      },
      {
        description: 'auth.complete_first_login',
        details: {
          user: { fullName: 'Олег Петренко', role: 'driver' },
        },
        id: 'event-first-login',
        occurredAt: '2026-07-23T09:57:00.000Z',
        title: 'auth.complete_first_login',
        type: 'auth.complete_first_login',
      },
    ],
  });
  const service = new HttpAdminOverviewService(transport);

  const result = await service.getOverview();

  assert.equal(result.recentEvents.length, 1);
  assert.equal(result.recentEvents[0].title, 'Пароль змінено');
  assert.equal(
    result.recentEvents[0].description,
    'Олег Петренко · Перший вхід завершено',
  );
  assert.equal(result.recentEvents[0].accent, 'green');
});

test('HTTP admin overview adapter uses compact templates for meaningful backend vehicle events', async () => {
  const transport = new FakeTransport({
    ...overview,
    recentEvents: [
      {
        description: 'AA 5566 OC переведено у ремонт: ДТП',
        id: 'event-breakdown-custom',
        occurredAt: '2026-07-23T09:50:00.000Z',
        title: 'Борт AA 5566 OC потребує ремонту',
        type: 'vehicle.breakdown',
      },
    ],
  });
  const service = new HttpAdminOverviewService(transport);

  const result = await service.getOverview();

  assert.equal(result.recentEvents[0].title, 'Борт переведено в ремонт');
  assert.equal(
    result.recentEvents[0].description,
    'AA 5566 OC · ДТП',
  );
});

test('HTTP admin overview adapter rejects malformed counters without showing stale mock values', async () => {
  const transport = new FakeTransport({
    ...overview,
    metrics: { ...overview.metrics, driversOnShift: { current: 3 } },
  });
  const service = new HttpAdminOverviewService(transport);

  await assert.rejects(
    () => service.getOverview(),
    (error) =>
      error instanceof ApiError &&
      error.code === 'ADMIN_OVERVIEW_RESPONSE_INVALID',
  );
});
