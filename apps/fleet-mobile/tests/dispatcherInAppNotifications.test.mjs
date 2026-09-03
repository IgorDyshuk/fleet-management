import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getDispatcherInAppNotifications,
} from '../src/features/dispatcher/dispatcherInAppNotifications.ts';

const reason = (code, overrides = {}) => ({
  code,
  detectedAt: '2026-08-21T10:00:00.000Z',
  details: null,
  resolvedAt: null,
  resolvedBy: null,
  source: 'system',
  summary: code,
  ...overrides,
});

const order = (overrides = {}) => ({
  activeVehicleShift: null,
  assignedVehicle: null,
  assignment: null,
  attentionReasons: [],
  createdAt: '2026-08-21T08:00:00.000Z',
  customerName: 'Ірина Бондаренко',
  destinationAddress: 'Київський крематорій',
  id: 'order-1',
  operationType: 'mortuary_pickup',
  orderNumber: 'PF-2026-000001',
  pickupAddress: 'вул. Велика Васильківська, 102',
  priority: 'urgent',
  scheduledAt: '2026-08-21T16:00:00.000Z',
  serviceClass: 'standard',
  status: 'assigned',
  updatedAt: '2026-08-21T08:00:00.000Z',
  version: 1,
  ...overrides,
});

const projection = (...orders) => Object.fromEntries(orders.map((item) => [item.id, item]));

test('dispatcher receives the logist assignment and urgent driver acceptance once', () => {
  const unassigned = order({ status: 'waiting_logist' });
  const pending = order({
    assignedVehicle: { boardNumber: '17', id: 'vehicle-1', model: 'Mercedes', plateNumber: 'AA1234AA' },
    assignment: { id: 'assignment-1', status: 'pending_driver' },
    version: 2,
  });
  const confirmed = {
    ...pending,
    assignment: { ...pending.assignment, status: 'confirmed' },
    version: 3,
  };

  assert.deepEqual(
    getDispatcherInAppNotifications(projection(unassigned), projection(pending))
      .map((notification) => notification.title),
    ['Борт призначено'],
  );
  assert.deepEqual(
    getDispatcherInAppNotifications(projection(pending), projection(confirmed))
      .map((notification) => notification.title),
    ['Водій підтвердив рейс'],
  );
});

test('dispatcher receives urgent order-problem and pickup attention notifications', () => {
  const before = order();
  const kinds = [
    ['driver_rejected', 'Водій відмовив'],
    ['driver_confirmation_timeout', 'Водій не відповів'],
    ['resource_unavailable', 'Борт недоступний'],
    ['pickup_soon', 'Скоро подача без борта'],
    ['pickup_overdue', 'Подача без борта'],
  ];

  for (const [code, title] of kinds) {
    const next = {
      ...before,
      attentionReasons: [reason(code)],
      version: 2,
    };
    assert.equal(
      getDispatcherInAppNotifications(projection(before), projection(next))[0]?.title,
      title,
    );
    if (code === 'pickup_soon' || code === 'pickup_overdue') {
      assert.equal(
        getDispatcherInAppNotifications(projection(before), projection(next))[0]
          ?.presentationPriority,
        'secondary',
      );
    }
  }
});

test('dispatcher receives one breakdown notification for all orders of the same board', () => {
  const beforeOne = order({ id: 'order-1', attentionReasons: [], version: 1 });
  const beforeTwo = order({ id: 'order-2', orderNumber: 'PF-2026-000002', attentionReasons: [], version: 1 });
  const unavailableOne = {
    ...beforeOne,
    attentionReasons: [reason('resource_unavailable', {
      detectedAt: '2026-08-21T10:00:00.000Z',
      details: { vehicleBoardNumber: 'Cadillac', vehicleId: 'vehicle-1', vehiclePlateNumber: 'AA 3333 AA' },
    })],
    status: 'waiting_logist',
    version: 2,
  };
  const unavailableTwo = {
    ...beforeTwo,
    attentionReasons: [reason('resource_unavailable', {
      detectedAt: '2026-08-21T10:00:01.000Z',
      details: { vehicleBoardNumber: 'Cadillac', vehicleId: 'vehicle-1', vehiclePlateNumber: 'AA 3333 AA' },
    })],
    status: 'waiting_logist',
    version: 2,
  };

  const notifications = getDispatcherInAppNotifications(
    projection(beforeOne, beforeTwo),
    projection(unavailableOne, unavailableTwo),
  );

  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].title, 'Борт недоступний');
  assert.match(notifications[0].message, /Cadillac · AA 3333 AA/);
  assert.match(notifications[0].message, /2 замовлень/);
  assert.match(notifications[0].target.href, /^\/\(app\)\/dispatcher\?/);
  assert.equal(notifications[0].aggregation?.affectedOrderCount, 2);
  assert.deepEqual(notifications[0].aggregation?.affectedOrderIds, ['order-1', 'order-2']);
  assert.equal(notifications[0].aggregation?.key, 'vehicle-breakdown:vehicle-1');
  assert.equal(notifications[0].presentationPriority, 'primary');
});

test('dispatcher receives cancellation and completion, but not a repeated projection', () => {
  const active = order();
  const cancelled = { ...active, status: 'cancelled', version: 2 };
  const completed = { ...active, status: 'completed', version: 2 };

  assert.equal(
    getDispatcherInAppNotifications(projection(active), projection(cancelled))[0]?.title,
    'Замовлення скасовано',
  );
  assert.equal(
    getDispatcherInAppNotifications(projection(active), projection(completed))[0]?.title,
    'Рейс завершено',
  );
  assert.deepEqual(
    getDispatcherInAppNotifications(projection(completed), projection(completed)),
    [],
  );
});
