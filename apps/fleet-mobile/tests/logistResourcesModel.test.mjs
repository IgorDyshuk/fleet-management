import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createLogistVehicleResourceItems,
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
  assert.equal(items[0].operationalLabel, 'В дорозі');
  assert.match(items[0].freeWindow, /^Сьогодні з /);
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
