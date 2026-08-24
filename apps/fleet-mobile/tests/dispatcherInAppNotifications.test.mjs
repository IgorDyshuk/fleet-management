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
  }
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
