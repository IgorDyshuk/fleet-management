import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildVehicleHistoryLabels,
  formatVehicleHistoryValue,
  getOrderHistoryEventTitle,
  getVehicleHistoryIds,
  getVehicleHistoryPresentation,
  getVisibleOrderHistoryChanges,
} from '../src/features/dispatcher/orderHistoryVisibilityModel.ts';

const entry = (changes, overrides = {}) => ({
  actor: { id: 'logist-1', name: 'Test Logist', role: 'logist' },
  changes,
  id: 'history-1',
  occurredAt: '2026-08-12T17:23:04.943Z',
  orderId: 'order-1',
  statusAtChange: 'assigned',
  summary: 'Зміни замовлення',
  type: 'updated',
  versionAfter: 5,
  versionBefore: 4,
  ...overrides,
});

const fields = (changes) => getVisibleOrderHistoryChanges(changes).map((change) => change.field);

test('board reassignment hides unchanged financial and internal fields', () => {
  const historyEntry = entry([
    { after: 'assigned', before: 'assigned', field: 'status' },
    { after: 'vehicle-04', before: 'vehicle-12', field: 'vehicleId' },
    { after: 1600, before: 1600, field: 'plannedExecutorPaymentMinor' },
    { after: 98409, before: 98409, field: 'companyRemainderMinor' },
    { after: [], before: [], field: 'resolvedAttentionCodes' },
    { after: 'superseded', before: 'scheduled', field: 'assignmentStatus' },
  ], { summary: 'Призначено інший борт' });

  assert.deepEqual(fields(historyEntry), ['vehicleId']);
  assert.equal(getOrderHistoryEventTitle(historyEntry), 'Борт перепризначено');
});

test('first assignment keeps actual status, board and financial changes', () => {
  const historyEntry = entry([
    { after: 'assigned', before: 'waiting_logist', field: 'status' },
    { after: 'vehicle-12', before: null, field: 'vehicleId' },
    { after: 1600, before: null, field: 'plannedExecutorPaymentMinor' },
    { after: 98409, before: null, field: 'companyRemainderMinor' },
    { after: [], before: [], field: 'resolvedAttentionCodes' },
  ], { summary: 'Призначено борт Mercedes' });

  assert.deepEqual(fields(historyEntry), [
    'status',
    'vehicleId',
    'plannedExecutorPaymentMinor',
    'companyRemainderMinor',
  ]);
  assert.equal(getOrderHistoryEventTitle(historyEntry), 'Борт призначено');
});

test('driver trip-stage changes keep the precise before and after labels', () => {
  const historyEntry = entry([
    { after: 'departed_to_pickup', before: 'assigned', field: 'tripStage' },
  ], {
    actor: { id: 'driver-1', name: 'Test Driver', role: 'driver' },
    // The field is authoritative even for a legacy server event that still
    // uses the old generic event type.
    type: 'status_changed',
  });

  assert.equal(getOrderHistoryEventTitle(historyEntry), 'Статус рейсу змінено');
  assert.deepEqual(fields(historyEntry), ['tripStage']);
});

test('condition edit keeps only changed fields and supports multiple changes', () => {
  const historyEntry = entry([
    { after: '2026-08-13T10:00:00.000Z', before: '2026-08-13T09:00:00.000Z', field: 'scheduledAt' },
    { after: 'вул. Нова, 2', before: 'вул. Стара, 1', field: 'pickupAddress' },
    { after: 'вул. Однакова, 3', before: 'вул. Однакова, 3', field: 'destinationAddress' },
    { after: 'urgent', before: 'planned', field: 'priority' },
  ]);

  assert.deepEqual(fields(historyEntry), ['scheduledAt', 'pickupAddress', 'priority']);
});

test('equal strings, numbers, nulls and arrays are removed from presentation', () => {
  const historyEntry = entry([
    { after: 'same', before: 'same', field: 'dispatcherComment' },
    { after: 10, before: 10, field: 'deceasedWeightKg' },
    { after: null, before: null, field: 'customerName' },
    { after: ['pickup_overdue'], before: ['pickup_overdue'], field: 'resolvedAttentionCodes' },
    { after: ['a', 'b'], before: ['a', 'b'], field: 'resolvedAttentionCodes' },
    { after: ['b'], before: ['a'], field: 'resolvedAttentionCodes' },
  ]);

  assert.deepEqual(getVisibleOrderHistoryChanges(historyEntry), []);
});

test('mock-style reassignment keeps the assigned vehicle and hides superseded status', () => {
  const historyEntry = entry([
    { after: 'Борт 04', before: 'Борт 02', field: 'assignedVehicle' },
    { after: 'superseded', before: 'scheduled', field: 'assignmentStatus' },
  ], { summary: 'Перепризначено Борт 04' });

  assert.deepEqual(fields(historyEntry), ['assignedVehicle']);
  assert.equal(getOrderHistoryEventTitle(historyEntry), 'Борт перепризначено');
});

test('vehicle history values prefer server labels and current board projection over ids', () => {
  const change = {
    after: 'vehicle-current',
    afterDisplay: 'AA 4444 AA',
    afterSecondaryDisplay: 'Mercedes',
    before: 'vehicle-old',
    field: 'vehicleId',
  };

  assert.equal(formatVehicleHistoryValue(change, 'after'), 'AA 4444 AA');
  assert.deepEqual(getVehicleHistoryPresentation(change, 'after'), {
    primary: 'AA 4444 AA',
    secondary: 'Mercedes',
  });
  assert.equal(formatVehicleHistoryValue({ ...change, afterDisplay: null }, 'after', {
    'vehicle-current': { primary: 'AA 2222 AA', secondary: 'Mercedes' },
  }), 'AA 2222 AA');
  assert.equal(formatVehicleHistoryValue({ ...change, before: 'a0cdf3ff-f1e1-44c4-9a1e-1ceaa4875b95', beforeDisplay: null }, 'before'), 'a0cdf3ff-f1e1-44c4-9a1e-1ceaa4875b95');
});

test('historical vehicle ids are enriched from the vehicle directory on both sides', () => {
  const labels = buildVehicleHistoryLabels([
    { id: 'vehicle-previous', name: 'Mercedes', registrationNumber: 'AA 1111 AA' },
    { id: 'vehicle-next', name: 'Cadillac', registrationNumber: 'AA 2222 AA' },
  ]);
  const change = {
    after: 'vehicle-next',
    before: 'vehicle-previous',
    field: 'vehicleId',
  };

  assert.deepEqual(getVehicleHistoryPresentation(change, 'before', labels), {
    primary: 'AA 1111 AA',
    secondary: 'Mercedes',
  });
  assert.deepEqual(getVehicleHistoryPresentation(change, 'after', labels), {
    primary: 'AA 2222 AA',
    secondary: 'Cadillac',
  });
});

test('historical vehicle lookup collects only UUIDs from vehicle changes', () => {
  const ids = getVehicleHistoryIds([
    entry([
      { after: '5582aed0-ca31-4f70-b314-97b5664554c9', before: 'a0cdf3ff-f1e1-44c4-9a1e-1ceaa4875b95', field: 'vehicleId' },
      { after: 'assigned', before: 'waiting_logist', field: 'status' },
    ]),
    entry([
      { after: 'AA 2222 AA', before: 'Борт 04', field: 'assignedVehicle' },
    ], { id: 'history-2' }),
  ]);

  assert.deepEqual(ids, [
    'a0cdf3ff-f1e1-44c4-9a1e-1ceaa4875b95',
    '5582aed0-ca31-4f70-b314-97b5664554c9',
  ]);
});
