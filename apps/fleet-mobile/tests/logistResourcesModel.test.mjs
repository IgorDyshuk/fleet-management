import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createLogistVehicleResourceItemsFromAdminVehicles,
  createLogistVehicleResourceItems,
  getLogistResourceSections,
  getLogistResourcesSummary,
} from '../src/features/logist/logistResourcesModel.ts';

const now = new Date('2026-08-15T07:00:00.000Z');

const vehicle = (id, operationalStatus = 'ready') => ({
  boardNumber: `Борт ${id}`,
  id,
  model: `Модель ${id}`,
  operationalStatus,
  plateNumber: `AA ${id}`,
  supportsStandard: true,
  supportsXl: false,
});

const order = ({
  attentionReasons,
  assignmentStatus = 'scheduled',
  id,
  scheduledAt,
  scheduledEndAt = null,
  status = 'assigned',
  tripStage = 'not_started',
  vehicleId,
}) => ({
  assignedVehicle: { boardNumber: `Борт ${vehicleId}`, id: vehicleId, model: `Модель ${vehicleId}`, plateNumber: null },
  assignment: { assignedAt: scheduledAt, assignedBy: { id: 'logist', name: 'Логіст', role: 'logist' }, confirmationExpiresAt: null, id: `assignment-${id}`, orderId: id, status: assignmentStatus, vehicleId },
  attentionReasons,
  createdAt: scheduledAt,
  customerName: null,
  destinationAddress: 'Кладовище',
  id,
  operationType: 'mortuary_pickup',
  orderNumber: `PF-${id}`,
  pickupAddress: 'Адреса подачі',
  priority: 'planned',
  scheduledAt,
  scheduledEndAt,
  serviceClass: 'standard',
  status,
  tripStage,
});

test('resources projection keeps vehicle future plan when no active driver shift exists', () => {
  const items = createLogistVehicleResourceItems({
    now,
    orders: [order({ id: 'future', scheduledAt: '2026-08-15T12:00:00.000Z', vehicleId: 'free' })],
    shifts: [],
    users: [],
    vehicles: [vehicle('free')],
  });

  assert.equal(items[0].driver, null);
  assert.equal(items[0].currentOrder, null);
  assert.deepEqual(items[0].upcomingOrders.map((item) => item.id), ['future']);
  assert.match(items[0].freeWindow, /^До /);
});

test('resources projection resolves driver through active vehicle shift and shows current order', () => {
  const items = createLogistVehicleResourceItems({
    now,
    orders: [
      order({
        id: 'current',
        scheduledAt: '2026-08-15T08:00:00.000Z',
        scheduledEndAt: '2026-08-15T10:00:00.000Z',
        status: 'in_progress',
        tripStage: 'departed_to_pickup',
        vehicleId: 'active',
      }),
      order({ id: 'later', scheduledAt: '2026-08-15T12:30:00.000Z', vehicleId: 'active' }),
    ],
    shifts: [{ driverId: 'driver-1', endedAt: null, endedByUserId: null, endReason: null, id: 'shift-1', startedAt: '2026-08-15T06:00:00.000Z', status: 'active', vehicleId: 'active' }],
    users: [{ fullName: 'Олег Петренко', id: 'driver-1', isActive: true, lastVehicleId: 'active', role: 'driver' }],
    vehicles: [vehicle('active')],
  });

  assert.equal(items[0].driver?.fullName, 'Олег Петренко');
  assert.equal(items[0].currentOrder?.id, 'current');
  assert.deepEqual(items[0].upcomingOrders.map((item) => item.id), ['later']);
  assert.equal(items[0].operationalLabel, 'До подачі');
  assert.equal(items[0].statusTone, 'info');
  assert.match(items[0].freeWindow, /^Сьогодні з /);
});

test('resources HTTP projection preserves board-first driver and order context', () => {
  const currentOrder = order({
    id: 'http-current',
    scheduledAt: '2026-08-15T08:00:00.000Z',
    scheduledEndAt: '2026-08-15T10:00:00.000Z',
    status: 'in_progress',
    tripStage: 'departed_to_pickup',
    vehicleId: 'http-active',
  });
  currentOrder.assignedVehicle = {
    boardNumber: 'Mercedes Sprinter',
    id: 'http-active',
    model: 'Mercedes Sprinter',
    plateNumber: 'AA 2222 AA',
  };

  const items = createLogistVehicleResourceItemsFromAdminVehicles({
    now,
    orders: [currentOrder],
    vehicles: [{
      activeShift: { id: 'http-shift', startedAt: '2026-08-15T06:00:00.000Z' },
      assignedDriver: { id: 'http-driver', fullName: 'Олег Петренко' },
      createdAt: '2026-08-01T06:00:00.000Z',
      id: 'http-active',
      isActive: true,
      name: 'Mercedes Sprinter',
      registrationNumber: 'AA 2222 AA',
      serviceClass: 'standard',
      status: 'in_use',
      updatedAt: '2026-08-15T06:00:00.000Z',
      version: 3,
    }],
  });

  assert.equal(items[0].model, 'Mercedes Sprinter');
  assert.equal(items[0].vehicle.plateNumber, 'AA 2222 AA');
  assert.equal(items[0].driver?.fullName, 'Олег Петренко');
  assert.equal(items[0].shift?.id, 'http-shift');
  assert.equal(items[0].currentOrder?.id, 'http-current');
});

test('resources distinguish technical availability, shift availability and trip stages', () => {
  const items = createLogistVehicleResourceItems({
    now,
    orders: [
      order({
        id: 'arrived',
        scheduledAt: '2026-08-15T08:00:00.000Z',
        status: 'in_progress',
        tripStage: 'arrived_pickup',
        vehicleId: 'arrived',
      }),
      order({
        id: 'destination',
        scheduledAt: '2026-08-15T08:00:00.000Z',
        status: 'in_progress',
        tripStage: 'departed_to_destination',
        vehicleId: 'destination',
      }),
      order({
        assignmentStatus: 'pending_driver',
        id: 'pending',
        scheduledAt: '2026-08-15T08:00:00.000Z',
        tripStage: 'pending_driver',
        vehicleId: 'pending',
      }),
      order({
        attentionReasons: [{ code: 'pickup_overdue', detectedAt: '2026-08-15T07:00:00.000Z', details: null, resolvedAt: null, resolvedBy: null, source: 'system', summary: 'Подача минула' }],
        id: 'overdue',
        scheduledAt: '2026-08-15T08:00:00.000Z',
        status: 'in_progress',
        tripStage: 'departed_to_pickup',
        vehicleId: 'overdue',
      }),
    ],
    shifts: [{ driverId: 'driver-1', endedAt: null, endedByUserId: null, endReason: null, id: 'shift-1', startedAt: '2026-08-15T06:00:00.000Z', status: 'active', vehicleId: 'shift' }],
    users: [{ fullName: 'Олег Петренко', id: 'driver-1', isActive: true, lastVehicleId: 'shift', role: 'driver' }],
    vehicles: [
      vehicle('free'),
      vehicle('shift'),
      vehicle('arrived'),
      vehicle('destination'),
      vehicle('pending'),
      vehicle('overdue'),
      vehicle('sanitation', 'sanitation'),
      vehicle('inactive', 'inactive'),
    ],
  });

  const item = (id) => items.find((candidate) => candidate.id === id);
  assert.deepEqual(
    [
      ['free', 'Вільний', 'success'],
      ['shift', 'Вільний', 'success'],
      ['arrived', 'На подачі', 'info'],
      ['destination', 'До призначення', 'info'],
      ['pending', 'Вільний', 'success'],
      ['overdue', 'До подачі', 'info'],
      ['sanitation', 'Обробка', 'warning'],
      ['inactive', 'Неактивний', 'muted'],
    ].map(([id, label, tone]) => [id, item(id)?.operationalLabel, item(id)?.statusTone]),
    [
      ['free', 'Вільний', 'success'],
      ['shift', 'Вільний', 'success'],
      ['arrived', 'На подачі', 'info'],
      ['destination', 'До призначення', 'info'],
      ['pending', 'Вільний', 'success'],
      ['overdue', 'До подачі', 'info'],
      ['sanitation', 'Обробка', 'warning'],
      ['inactive', 'Неактивний', 'muted'],
    ],
  );
});

test('resources projection renders repair as a compact dedicated state and counts summary', () => {
  const items = createLogistVehicleResourceItems({
    now,
    orders: [],
    shifts: [{ driverId: 'driver-1', endedAt: null, endedByUserId: null, endReason: null, id: 'shift-1', startedAt: '2026-08-15T06:00:00.000Z', status: 'active', vehicleId: 'active' }],
    users: [{ fullName: 'Олег Петренко', id: 'driver-1', isActive: true, lastVehicleId: 'active', role: 'driver' }],
    vehicles: [vehicle('active'), vehicle('free'), vehicle('repair', 'repair')],
  });

  const repair = items.find((item) => item.id === 'repair');
  assert.equal(repair?.isRepair, true);
  assert.equal(repair?.operationalLabel, 'На ремонті');
  assert.deepEqual(getLogistResourcesSummary(items), {
    activeShifts: 1,
    freeVehicles: 1,
    repairVehicles: 1,
  });
});

test('resources sections keep free, working and broken boards in order', () => {
  const items = createLogistVehicleResourceItems({
    now,
    orders: [
      order({
        id: 'working',
        scheduledAt: '2026-08-15T08:00:00.000Z',
        status: 'in_progress',
        tripStage: 'departed_to_pickup',
        vehicleId: 'working',
      }),
    ],
    shifts: [],
    users: [],
    vehicles: [vehicle('free'), vehicle('working'), vehicle('repair', 'repair'), vehicle('inactive', 'inactive')],
  });

  assert.deepEqual(
    getLogistResourceSections(items).map((section) => [section.key, section.items.map((item) => item.id)]),
    [
      ['free', ['free']],
      ['working', ['working']],
      ['broken', ['repair', 'inactive']],
    ],
  );
});
