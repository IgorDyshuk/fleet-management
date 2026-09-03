import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getVehicleBreakdownFallbackNotifications,
  vehicleBreakdownNotificationId,
} from '../src/features/fleet/vehicleBreakdownInAppNotifications.ts';

const vehicle = (overrides = {}) => ({
  activeShift: null,
  assignedDriver: null,
  createdAt: '2026-08-21T12:00:00.000Z',
  id: 'vehicle-1',
  isActive: true,
  name: 'Cadillac',
  registrationNumber: 'AA 3333 AA',
  serviceClass: 'vip',
  status: 'available',
  updatedAt: '2026-08-21T12:00:00.000Z',
  version: 3,
  ...overrides,
});

test('admin receives one fallback alert when a board enters maintenance after the baseline', () => {
  const nextVehicle = vehicle({ status: 'maintenance', version: 4 });
  const notifications = getVehicleBreakdownFallbackNotifications({
    nextVehicles: [nextVehicle],
    previousVehicles: new Map([['vehicle-1', { status: 'available', version: 3 }]]),
    role: 'admin',
  });

  assert.equal(notifications.length, 1);
  assert.equal(notifications[0]?.id, vehicleBreakdownNotificationId(nextVehicle));
  assert.match(notifications[0]?.message ?? '', /Cadillac · AA 3333 AA/);
  assert.match(notifications[0]?.message ?? '', /Активних замовлень не було/);
  assert.equal(notifications[0]?.aggregation?.affectedOrderCount, 0);
  assert.match(notifications[0]?.target?.href ?? '', /admin\/vehicles\/vehicle-1/);
});

test('first maintenance list does not replay an old repair as a new alert', () => {
  assert.deepEqual(getVehicleBreakdownFallbackNotifications({
    nextVehicles: [vehicle({ status: 'maintenance', version: 4 })],
    previousVehicles: new Map(),
    role: 'admin',
  }), []);
});

test('fallback keeps the last known affected-order count while assignments are being released', () => {
  const input = {
    affectedOrdersByVehicle: new Map([['vehicle-1', [
      { id: 'order-1', orderNumber: 'PF-2026-000001' },
      { id: 'order-2', orderNumber: 'PF-2026-000002' },
      { id: 'order-3', orderNumber: 'PF-2026-000003' },
    ]]]),
    nextVehicles: [vehicle({ status: 'maintenance', version: 4 })],
    previousVehicles: new Map([['vehicle-1', { status: 'in_use', version: 3 }]]),
    role: 'logist',
  };

  const notifications = getVehicleBreakdownFallbackNotifications(input);
  assert.equal(notifications.length, 1);
  assert.match(notifications[0]?.message ?? '', /3 замовлень/);
  assert.equal(notifications[0]?.aggregation?.affectedOrderCount, 3);
  assert.deepEqual(notifications[0]?.aggregation?.affectedOrderIds, ['order-1', 'order-2', 'order-3']);
  assert.equal(notifications[0]?.aggregation?.key, 'vehicle-breakdown:vehicle-1');
  assert.match(notifications[0]?.target?.href ?? '', /logist\?tab=queue/);
});

test('logist fallback opens the broken board for zero orders and the exact order for one', () => {
  const baseline = new Map([['vehicle-1', { status: 'in_use', version: 3 }]]);
  const nextVehicles = [vehicle({ status: 'maintenance', version: 4 })];

  const zero = getVehicleBreakdownFallbackNotifications({
    nextVehicles,
    previousVehicles: baseline,
    role: 'logist',
  })[0];
  const one = getVehicleBreakdownFallbackNotifications({
    affectedOrdersByVehicle: new Map([['vehicle-1', [
      { id: 'order-1', orderNumber: 'PF-2026-000001' },
    ]]]),
    nextVehicles,
    previousVehicles: baseline,
    role: 'logist',
  })[0];

  assert.match(zero?.target?.href ?? '', /logist\/resources\/vehicle-1/);
  assert.match(one?.message ?? '', /PF-2026-000001/);
  assert.match(one?.target?.href ?? '', /logist\/orders\/order-1/);
});
