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
  assert.match(notifications[0]?.message ?? '', /Активних замовлень не було/);
  assert.match(notifications[0]?.target?.href ?? '', /admin\/vehicles\/vehicle-1/);
});

test('first maintenance list does not replay an old repair as a new alert', () => {
  assert.deepEqual(getVehicleBreakdownFallbackNotifications({
    nextVehicles: [vehicle({ status: 'maintenance', version: 4 })],
    previousVehicles: new Map(),
    role: 'admin',
  }), []);
});

test('logist fallback is limited to a board without an active assigned order', () => {
  const input = {
    nextVehicles: [vehicle({ status: 'maintenance', version: 4 })],
    previousVehicles: new Map([['vehicle-1', { status: 'in_use', version: 3 }]]),
    role: 'logist',
  };

  assert.equal(getVehicleBreakdownFallbackNotifications(input).length, 1);
  assert.deepEqual(getVehicleBreakdownFallbackNotifications({
    ...input,
    activeAssignedVehicleIds: new Set(['vehicle-1']),
  }), []);
});
