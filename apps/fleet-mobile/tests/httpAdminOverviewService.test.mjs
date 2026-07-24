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
