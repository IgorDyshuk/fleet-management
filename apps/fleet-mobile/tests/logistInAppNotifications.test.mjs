import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getLogistInAppNotifications,
} from '../src/features/logist/logistInAppNotifications.ts';

const reason = (code, overrides = {}) => ({
  code,
  detectedAt: '2026-08-20T10:00:00.000Z',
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
  createdAt: '2026-08-20T08:00:00.000Z',
  customerName: 'Ірина Бондаренко',
  destinationAddress: 'Київський крематорій',
  id: 'order-1',
  operationType: 'mortuary_pickup',
  orderNumber: 'PF-2026-000001',
  pickupAddress: 'вул. Велика Васильківська, 102',
  priority: 'planned',
  scheduledAt: '2026-08-20T16:00:00.000Z',
  serviceClass: 'standard',
  status: 'waiting_logist',
  updatedAt: '2026-08-20T08:00:00.000Z',
  version: 1,
  ...overrides,
});

const projection = (...orders) => Object.fromEntries(orders.map((item) => [item.id, item]));

test('logist receives new urgent and planned orders with their expected priority', () => {
  const planned = order();
  const urgent = order({ id: 'order-2', orderNumber: 'PF-2026-000002', priority: 'urgent' });
  const notices = getLogistInAppNotifications({}, projection(planned, urgent));

  assert.deepEqual(
    notices.map((notice) => [notice.title, notice.priority]),
    [
      ['Нове планове замовлення', 'normal'],
      ['Нове термінове замовлення', 'critical'],
    ],
  );
});

test('logist receives driver acceptance, refusal and timeout notices', () => {
  const pending = order({
    assignment: { id: 'assignment-1', status: 'pending_driver' },
    priority: 'urgent',
    status: 'assigned',
  });
  const accepted = { ...pending, assignment: { ...pending.assignment, status: 'confirmed' }, version: 2 };
  const refused = {
    ...pending,
    assignment: { ...pending.assignment, status: 'cancelled' },
    attentionReasons: [reason('driver_rejected')],
    status: 'waiting_logist',
    version: 2,
  };
  const timedOut = {
    ...pending,
    assignment: { ...pending.assignment, status: 'timed_out' },
    attentionReasons: [reason('driver_confirmation_timeout')],
    status: 'waiting_logist',
    version: 2,
  };

  assert.equal(
    getLogistInAppNotifications(projection(pending), projection(accepted))[0].title,
    'Водій підтвердив рейс',
  );
  assert.equal(
    getLogistInAppNotifications(projection(pending), projection(refused))[0].title,
    'Водій відмовив',
  );
  assert.equal(
    getLogistInAppNotifications(projection(pending), projection(timedOut))[0].title,
    'Водій не відповів',
  );

  assert.deepEqual(
    getLogistInAppNotifications(
      projection(pending),
      projection(accepted),
      new Date(),
      { suppressUrgentResponseForOrderId: pending.id },
    ),
    [],
  );
  assert.deepEqual(
    getLogistInAppNotifications(
      projection(pending),
      projection(refused),
      new Date(),
      { suppressUrgentResponseForOrderId: pending.id },
    ),
    [],
  );
  assert.deepEqual(
    getLogistInAppNotifications(
      projection(pending),
      projection(timedOut),
      new Date(),
      { suppressUrgentResponseForOrderId: pending.id },
    ),
    [],
  );
});

test('logist receives change, pickup-soon and grouped resource notices without a standalone conflict banner', () => {
  const assigned = order({
    assignedVehicle: { boardNumber: '17', id: 'vehicle-1', model: 'Mercedes', plateNumber: 'AA1234AA' },
    assignment: { id: 'assignment-1', status: 'confirmed' },
    status: 'assigned',
  });
  const changed = {
    ...assigned,
    attentionReasons: [reason('order_changed')],
    version: 2,
  };
  const conflicting = {
    ...assigned,
    attentionReasons: [reason('assignment_conflict')],
    version: 2,
  };
  const unassignedBeforeWindow = order({ scheduledAt: '2026-08-20T14:01:00.000Z' });
  const unassignedInWindow = { ...unassignedBeforeWindow, scheduledAt: '2026-08-20T13:59:00.000Z', version: 2 };
  const unavailableOne = {
    ...assigned,
    id: 'order-2',
    orderNumber: 'PF-2026-000002',
    attentionReasons: [reason('resource_unavailable', { details: { vehicleId: 'vehicle-1' } })],
    status: 'waiting_logist',
    version: 2,
  };
  const unavailableTwo = {
    ...unavailableOne,
    id: 'order-3',
    orderNumber: 'PF-2026-000003',
    attentionReasons: [reason('resource_unavailable', {
      detectedAt: '2026-08-20T12:00:01.000Z',
      details: { vehicleBoardNumber: 'Cadillac', vehicleId: 'vehicle-1', vehiclePlateNumber: 'AA 3333 AA' },
    })],
  };
  const now = new Date('2026-08-20T12:00:00.000Z');

  assert.equal(
    getLogistInAppNotifications(projection(assigned), projection(changed), now)[0].title,
    'Змінено умови замовлення',
  );
  assert.deepEqual(
    getLogistInAppNotifications(projection(assigned), projection(conflicting), now),
    [],
  );
  assert.equal(
    getLogistInAppNotifications(
      projection(unassignedBeforeWindow),
      projection(unassignedInWindow),
      now,
    )[0].title,
    'Скоро подача без борта',
  );

  const grouped = getLogistInAppNotifications(
    projection(
      { ...unavailableOne, attentionReasons: [], version: 1 },
      { ...unavailableTwo, attentionReasons: [], version: 1 },
    ),
    projection(unavailableOne, unavailableTwo),
    now,
  );
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].title, 'Борт недоступний');
  assert.match(grouped[0].message, /Cadillac · AA 3333 AA/);
  assert.match(grouped[0].message, /2 замовлень/);
  assert.match(grouped[0].target.href, /tab=queue/);
  assert.equal(grouped[0].aggregation?.affectedOrderCount, 2);
  assert.deepEqual(grouped[0].aggregation?.affectedOrderIds, ['order-2', 'order-3']);
  assert.equal(grouped[0].aggregation?.key, 'vehicle-breakdown:vehicle-1');
  assert.equal(grouped[0].presentationPriority, 'primary');
});

test('logist receives pickup-soon as soon as the backend materializes that attention reason', () => {
  const before = order({ scheduledAt: '2026-08-20T13:59:00.000Z', version: 1 });
  const after = {
    ...before,
    attentionReasons: [reason('pickup_soon')],
    version: 2,
  };

  const notices = getLogistInAppNotifications(
    projection(before),
    projection(after),
    new Date('2026-08-20T12:00:00.000Z'),
  );

  assert.deepEqual(
    notices.map((notice) => [notice.id, notice.title, notice.priority]),
    [[
      `logist:pickup-soon:${after.id}:${after.scheduledAt}`,
      'Скоро подача без борта',
      'critical',
    ]],
  );
  assert.equal(notices[0]?.presentationPriority, 'secondary');
});

test('logist receives one combined dispatcher-change and schedule-conflict notification', () => {
  const beforeChanged = order({ id: 'order-1', orderNumber: 'PF-2026-000001', status: 'assigned', version: 1 });
  const beforeConflicting = order({ id: 'order-2', orderNumber: 'PF-2026-000002', status: 'assigned', version: 1 });
  const changed = {
    ...beforeChanged,
    attentionReasons: [
      reason('order_changed', { detectedAt: '2026-08-20T12:00:00.000Z' }),
      reason('assignment_conflict', {
        detectedAt: '2026-08-20T12:00:01.000Z',
        details: { conflictingOrderId: 'order-2', conflictingOrderNumber: 'PF-2026-000002' },
      }),
    ],
    scheduledAt: '2026-08-20T14:30:00.000Z',
    version: 2,
  };
  const conflicting = {
    ...beforeConflicting,
    attentionReasons: [reason('assignment_conflict', {
      detectedAt: '2026-08-20T12:00:01.000Z',
      details: { conflictingOrderId: 'order-1', conflictingOrderNumber: 'PF-2026-000001' },
    })],
    version: 2,
  };

  const notifications = getLogistInAppNotifications(
    projection(beforeChanged, beforeConflicting),
    projection(changed, conflicting),
    new Date('2026-08-20T12:00:00.000Z'),
  );

  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].title, 'Зміни створили конфлікт графіка');
  assert.match(notifications[0].message, /PF-2026-000001/);
  assert.match(notifications[0].message, /PF-2026-000002/);
});
