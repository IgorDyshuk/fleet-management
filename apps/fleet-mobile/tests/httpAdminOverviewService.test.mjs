import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError } from '@project-fleet/api-client';

import { HttpAdminOverviewService } from '../src/services/admin/httpAdminOverviewService.ts';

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
  assert.equal(result.recentEvents[1].accent, 'blue');
});

test('HTTP admin overview adapter keeps attention metadata for detail modal without extra requests', async () => {
  const transport = new FakeTransport({
    ...overview,
    attentionEvents: [
      {
        badge: 'Ремонт',
        description: 'ДТП: ДТП',
        details: {
          actor: { fullName: 'Адміністратор' },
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
  assert.equal(result.attentionEvents[0].updatedAt, '2026-07-23T08:08:00.000Z');
  assert.equal(result.attentionEvents[0].targetId, 'vehicle-real-id');
});

test('HTTP admin overview adapter hides raw backend vehicle event codes', async () => {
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

  assert.equal(result.recentEvents[0].title, 'Борт переведено в ремонт');
  assert.equal(
    result.recentEvents[0].description,
    'Борт переведено в ремонт',
  );
  assert.equal(result.recentEvents[0].accent, 'blue');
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
    'Mercedes Sprinter · AA 1020 BK · ДТП',
  );
  assert.equal(result.recentEvents[0].description.includes('vehicle.breakdown'), false);
  assert.equal(result.recentEvents[1].title, 'Оновлено дані борта');
  assert.equal(
    result.recentEvents[1].description,
    'Cadillac Escalade · AA 3344 MP · Змінено Стандартний → VIP',
  );
  assert.equal(result.recentEvents[2].title, 'Зміну розпочато');
  assert.equal(
    result.recentEvents[2].description,
    'Олег Петренко · Renault Trafic · AA 5566 OC',
  );
  assert.equal(transport.requests.length, 1);
});

test('HTTP admin overview adapter uses safe fallback for unknown and partial events', async () => {
  const transport = new FakeTransport({
    ...overview,
    recentEvents: [
      {
        description: 'internal.system.event',
        id: 'event-unknown',
        occurredAt: '2026-07-23T09:55:00.000Z',
        title: 'internal.system.event',
        type: 'internal.system.event',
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

  assert.equal(result.recentEvents[0].title, 'Системна подія');
  assert.equal(result.recentEvents[0].description, 'Сталася подія в системі');
  assert.equal(result.recentEvents[1].title, 'Оновлено дані борта');
  assert.equal(result.recentEvents[1].description, 'Оновлено дані борта');
});

test('HTTP admin overview adapter keeps meaningful backend vehicle event copy', async () => {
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

  assert.equal(result.recentEvents[0].title, 'Борт AA 5566 OC потребує ремонту');
  assert.equal(
    result.recentEvents[0].description,
    'AA 5566 OC переведено у ремонт: ДТП',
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
