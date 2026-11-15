import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildLogistAssignedBoardContext,
} from '../src/features/logist/logistAssignedBoardContextModel.ts';

const assignedVehicle = {
  boardNumber: 'Борт 12',
  id: 'vehicle-12',
  model: 'Mercedes-Benz Sprinter',
  plateNumber: 'AA 1020 BK',
};

const order = (overrides = {}) => ({
  assignedVehicle,
  assignment: null,
  status: 'assigned',
  tripStage: 'not_started',
  ...overrides,
});

const users = [
  { fullName: 'Іван Петренко', id: 'driver-1', isActive: true, lastVehicleId: 'vehicle-12', role: 'driver' },
  { fullName: 'Олег Коваль', id: 'driver-2', isActive: true, lastVehicleId: 'vehicle-12', role: 'driver' },
];

test('assigned-board context shows board name, plate number, and live shift driver', () => {
  const context = buildLogistAssignedBoardContext(order(), [
    { driverId: 'driver-1', endedAt: null, endedByUserId: null, endReason: null, id: 'shift-1', startedAt: '2026-08-04T08:00:00.000Z', status: 'active', vehicleId: 'vehicle-12' },
  ], users);

  assert.deepEqual(context, {
    boardIdentity: 'AA 1020 BK',
    driverName: 'Іван Петренко',
    executionStage: 'Ще не розпочато',
    boardName: 'Борт 12',
  });

  const afterDriverChange = buildLogistAssignedBoardContext(order(), [
    { driverId: 'driver-2', endedAt: null, endedByUserId: null, endReason: null, id: 'shift-2', startedAt: '2026-08-04T10:00:00.000Z', status: 'active', vehicleId: 'vehicle-12' },
  ], users);

  assert.equal(afterDriverChange?.driverName, 'Олег Коваль');
});

test('assigned-board context prefers the shared order shift projection', () => {
  const context = buildLogistAssignedBoardContext({
    ...order(),
    activeVehicleShift: {
      driver: { id: 'driver-2', name: 'Олег Коваль' },
      id: 'shift-from-order',
      startedAt: '2026-08-04T10:00:00.000Z',
    },
  }, [
    { driverId: 'driver-1', endedAt: null, endedByUserId: null, endReason: null, id: 'stale-shift', startedAt: '2026-08-04T08:00:00.000Z', status: 'active', vehicleId: 'vehicle-12' },
  ], users);

  assert.equal(context?.driverName, 'Олег Коваль');
});

test('assigned-board context does not use an inactive or another vehicle shift', () => {
  const context = buildLogistAssignedBoardContext(order(), [
    { driverId: 'driver-1', endedAt: '2026-08-04T09:00:00.000Z', endedByUserId: 'driver-1', endReason: 'driver_finished', id: 'shift-1', startedAt: '2026-08-04T08:00:00.000Z', status: 'completed', vehicleId: 'vehicle-12' },
    { driverId: 'driver-2', endedAt: null, endedByUserId: null, endReason: null, id: 'shift-2', startedAt: '2026-08-04T10:00:00.000Z', status: 'active', vehicleId: 'vehicle-22' },
  ], users);

  assert.equal(context?.driverName, 'Немає активної зміни');
});

test('assigned-board context derives execution text from the order lifecycle', () => {
  const cases = [
    [{ status: 'assigned', tripStage: 'not_started' }, 'Ще не розпочато'],
    [{ assignment: { status: 'pending_driver' }, status: 'assigned', tripStage: 'pending_driver' }, 'Очікує підтвердження водія'],
    [{ assignment: { status: 'pending_driver' }, status: 'assigned', tripStage: null }, 'Очікує підтвердження водія'],
    [{ status: 'in_progress', tripStage: 'departed_to_pickup' }, 'Їде до місця забору'],
    [{ status: 'in_progress', tripStage: 'arrived_pickup' }, 'На місці забору'],
    [{ status: 'in_progress', tripStage: 'departed_to_destination' }, 'Їде до пункту призначення'],
    [{ status: 'completed', tripStage: 'completed' }, 'Завершено'],
    [{ status: 'cancelled', tripStage: null }, 'Скасовано'],
  ];

  for (const [overrides, expected] of cases) {
    const context = buildLogistAssignedBoardContext(
      order(overrides),
      [],
      users,
    );
    assert.equal(context?.executionStage, expected);
  }
});

test('assigned-board context stays absent when no vehicle has been assigned', () => {
  assert.equal(
    buildLogistAssignedBoardContext(
      order({ assignedVehicle: null, status: 'waiting_logist', tripStage: null }),
      [],
      users,
    ),
    null,
  );
});


const completedOrder = (overrides = {}) => order({
  status: 'completed', tripStage: 'completed',
  completion: {
    completedAt: '2026-08-04T09:00:00Z', shiftId: 'historical-shift',
    driver: { id: 'deleted-driver', name: 'Олег Петренко' },
    vehicle: { ...assignedVehicle, boardNumber: 'Історичний борт', plateNumber: 'AA 1111 AA' },
  },
  ...overrides,
});

test('completed order shows its execution snapshot even after driver deletion and a new board shift', () => {
  const context = buildLogistAssignedBoardContext(completedOrder({
    assignedVehicle: { ...assignedVehicle, boardNumber: 'Перейменований борт', plateNumber: 'AA 9999 AA' },
    activeVehicleShift: { id: 'new-shift', driver: { id: 'driver-2', name: 'Інший Водій' }, startedAt: '2026-08-05T08:00:00Z' },
  }), [
    { id: 'new-shift', driverId: 'driver-2', vehicleId: assignedVehicle.id, status: 'active' },
  ], users);
  assert.deepEqual(context, {
    boardIdentity: 'AA 1111 AA', boardName: 'Історичний борт',
    driverName: 'Олег Петренко', executionStage: 'Завершено',
  });
});

test('completed execution remains visible without a live board assignment or users', () => {
  const context = buildLogistAssignedBoardContext(completedOrder({ assignedVehicle: null }), [], []);
  assert.equal(context.driverName, 'Олег Петренко');
  assert.equal(context.boardName, 'Історичний борт');
});

test('completed legacy orders without a snapshot never substitute the current driver or board', () => {
  const context = buildLogistAssignedBoardContext(completedOrder({
    completion: null,
    activeVehicleShift: { id: 'new-shift', driver: { id: 'driver-2', name: 'Інший Водій' } },
  }), [{ driverId: 'driver-2', status: 'active', vehicleId: assignedVehicle.id }], users);
  assert.equal(context.driverName, 'Виконавця не збережено');
  assert.equal(context.boardName, 'Дані борта не збережено');
});

test('operational orders continue showing the live shift even if an old completion is present', () => {
  const context = buildLogistAssignedBoardContext(completedOrder({
    status: 'in_progress', tripStage: 'departed_to_pickup',
    activeVehicleShift: { id: 'new-shift', driver: { id: 'driver-2', name: 'Інший Водій' } },
  }));
  assert.equal(context.driverName, 'Інший Водій');
  assert.equal(context.boardName, assignedVehicle.boardNumber);
});
