import assert from 'node:assert/strict';
import test from 'node:test';

import { buildLogistVehicleCandidates } from '../src/features/logist/logistVehicleCandidatesModel.ts';

const order = {
  assignedVehicle: null,
  createdAt: '2026-08-03T07:00:00.000Z',
  customerName: 'Ірина Бондаренко',
  destinationAddress: 'Крематорій',
  id: 'target',
  operationType: 'mortuary_pickup',
  orderNumber: 'PF-2026-01248',
  pickupAddress: 'вул. Прикладна, 1',
  priority: 'planned',
  scheduledAt: '2026-08-04T12:00:00.000Z',
  serviceClass: 'standard',
  status: 'waiting_logist',
};

const vehicle = (id, operationalStatus = 'ready') => ({
  boardNumber: `Борт ${id}`,
  id,
  model: 'Mercedes-Benz Sprinter',
  operationalStatus,
  plateNumber: `AA ${id} КК`,
  supportsStandard: true,
  supportsXl: id === 'vip',
});

test('vehicle candidates separate available warning and unavailable boards with an explanation', () => {
  const candidates = buildLogistVehicleCandidates({
    order,
    orders: [
      order,
      {
        ...order,
        assignedVehicle: { boardNumber: 'Борт busy', id: 'busy', model: 'Mercedes', plateNumber: null },
        id: 'current',
        orderNumber: 'PF-2026-01246',
        scheduledAt: '2026-08-04T10:00:00.000Z',
        status: 'in_progress',
      },
    ],
    shifts: [],
    users: [],
    vehicles: [vehicle('free'), vehicle('busy'), vehicle('repair', 'repair')],
  });

  assert.deepEqual(candidates.map((candidate) => candidate.availability), [
    'available',
    'warning',
    'unavailable',
  ]);
  assert.equal(candidates[1].currentOrder?.id, 'current');
  assert.equal(candidates[1].reason, 'Потрібно перевірити, чи вистачає часу між замовленнями');
  assert.match(candidates[2].reason ?? '', /Технічний стан/);
});

test('urgent order blocks a technically ready board without an active driver', () => {
  const [candidate] = buildLogistVehicleCandidates({
    order: { ...order, priority: 'urgent' },
    orders: [order],
    shifts: [],
    users: [],
    vehicles: [vehicle('free')],
  });

  assert.equal(candidate.availability, 'unavailable');
  assert.equal(candidate.reason, 'Немає активного водія для термінового замовлення');
});
