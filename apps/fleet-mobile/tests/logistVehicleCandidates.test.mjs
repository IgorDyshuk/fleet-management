import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildLogistVehicleCandidates,
  buildMockLogistAvailabilityOrders,
  getCandidateAvailabilityLabel,
  getCandidateBlockedReasonLabel,
  getCandidateWindowDurationMinutes,
  hasCandidateNeighborOrders,
  mapHttpLogistVehicleCandidates,
} from '../src/features/logist/logistVehicleCandidatesModel.ts';

const target = {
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

const assignedOrder = ({ id, vehicleId, start, end, orderNumber = id }) => ({
  ...target,
  assignedVehicle: { boardNumber: `Борт ${vehicleId}`, id: vehicleId, model: 'Mercedes', plateNumber: null },
  id,
  orderNumber,
  scheduledAt: start,
  scheduledEndAt: end,
  status: 'assigned',
});

test('vehicle candidates detect conflicts and the 30-minute turnaround warning', () => {
  const candidates = buildLogistVehicleCandidates({
    estimatedEndAt: '2026-08-04T13:30:00.000Z',
    order: target,
    orders: [
      target,
      assignedOrder({ id: 'conflict', vehicleId: 'conflict', start: '2026-08-04T12:50:00.000Z', end: '2026-08-04T14:00:00.000Z' }),
      assignedOrder({ id: 'short-before', vehicleId: 'before', start: '2026-08-04T10:00:00.000Z', end: '2026-08-04T11:45:00.000Z' }),
      assignedOrder({ id: 'short-after', vehicleId: 'after', start: '2026-08-04T13:45:00.000Z', end: '2026-08-04T15:00:00.000Z', orderNumber: 'PF-2026-01249' }),
    ],
    shifts: [],
    users: [],
    vehicles: [vehicle('free'), vehicle('conflict'), vehicle('before'), vehicle('after')],
  });

  assert.equal(candidates.find((candidate) => candidate.vehicle.id === 'free')?.availability, 'available');
  assert.equal(candidates.find((candidate) => candidate.vehicle.id === 'conflict')?.availability, 'unavailable');
  assert.match(candidates.find((candidate) => candidate.vehicle.id === 'conflict')?.reason ?? '', /Перетин/);
  assert.equal(candidates.find((candidate) => candidate.vehicle.id === 'conflict')?.blockingOrder?.id, 'conflict');
  assert.equal(candidates.find((candidate) => candidate.vehicle.id === 'before')?.availability, 'warning');
  assert.match(candidates.find((candidate) => candidate.vehicle.id === 'before')?.reason ?? '', /15 хв/);
  assert.equal(candidates.find((candidate) => candidate.vehicle.id === 'before')?.previousOrder?.id, 'short-before');
  assert.deepEqual(candidates.find((candidate) => candidate.vehicle.id === 'before')?.warningSources, ['previous_order']);
  assert.equal(candidates.find((candidate) => candidate.vehicle.id === 'after')?.availability, 'warning');
  assert.match(candidates.find((candidate) => candidate.vehicle.id === 'after')?.reason ?? '', /15 хв/);
  assert.doesNotMatch(candidates.find((candidate) => candidate.vehicle.id === 'after')?.reason ?? '', /PF-2026-01249/);
  assert.equal(candidates.find((candidate) => candidate.vehicle.id === 'after')?.nextOrder?.id, 'short-after');
  assert.deepEqual(candidates.find((candidate) => candidate.vehicle.id === 'after')?.warningSources, ['next_order']);
});

test('candidate rules block technical, class and urgent-driver incompatibilities', () => {
  const planned = buildLogistVehicleCandidates({
    estimatedEndAt: '2026-08-04T13:30:00.000Z',
    order: { ...target, serviceClass: 'vip' },
    orders: [target], shifts: [], users: [], vehicles: [vehicle('standard'), vehicle('repair', 'repair'), vehicle('vip')],
  });
  assert.equal(planned.find((candidate) => candidate.vehicle.id === 'standard')?.availability, 'unavailable');
  assert.equal(planned.find((candidate) => candidate.vehicle.id === 'repair')?.availability, 'unavailable');
  assert.equal(planned.find((candidate) => candidate.vehicle.id === 'vip')?.availability, 'available');

  const urgent = buildLogistVehicleCandidates({
    estimatedEndAt: '2026-08-04T13:30:00.000Z',
    order: { ...target, priority: 'urgent' },
    orders: [target], shifts: [], users: [], vehicles: [vehicle('free')],
  });
  assert.equal(urgent[0].availability, 'unavailable');
  assert.equal(urgent[0].reason, 'Немає активного водія для термінового замовлення');
});

test('candidate ordering and card data preserve available time windows and neighboring orders', () => {
  const candidates = buildLogistVehicleCandidates({
    estimatedEndAt: '2026-08-04T13:30:00.000Z',
    order: target,
    orders: [
      target,
      assignedOrder({
        id: 'warning-next',
        vehicleId: 'warning',
        start: '2026-08-04T13:45:00.000Z',
        end: '2026-08-04T15:00:00.000Z',
        orderNumber: 'PF-2026-01251',
      }),
      assignedOrder({
        id: 'unavailable-overlap',
        vehicleId: 'unavailable',
        start: '2026-08-04T12:15:00.000Z',
        end: '2026-08-04T13:45:00.000Z',
        orderNumber: 'PF-2026-01252',
      }),
    ],
    shifts: [],
    users: [],
    vehicles: [vehicle('warning'), vehicle('unavailable'), vehicle('available')],
  });

  assert.deepEqual(
    candidates.map((candidate) => candidate.vehicle.id),
    ['available', 'warning', 'unavailable'],
  );

  const available = candidates[0];
  assert.equal(available.reason, null);
  assert.equal(available.previousOrder, null);
  assert.equal(available.nextOrder, null);
  assert.equal(available.windowStartAt, target.scheduledAt);
  assert.equal(available.windowEndAt, '2026-08-04T13:30:00.000Z');
  assert.equal(getCandidateWindowDurationMinutes(available), 90);
  assert.equal(hasCandidateNeighborOrders(available), false);
  assert.equal(getCandidateAvailabilityLabel(available), 'Вільний на весь період');

  const warning = candidates[1];
  assert.equal(warning.nextOrder?.orderNumber, 'PF-2026-01251');
  assert.equal(warning.windowEndAt, '2026-08-04T13:45:00.000Z');
  assert.equal(getCandidateWindowDurationMinutes(warning), 105);
  assert.equal(hasCandidateNeighborOrders(warning), true);
  assert.equal(getCandidateAvailabilityLabel(warning), 'Наступний інтервал');
  assert.deepEqual(warning.warningSources, ['next_order']);

  const unavailable = candidates[2];
  assert.equal(unavailable.blockingOrder?.orderNumber, 'PF-2026-01252');
  assert.equal(unavailable.availability, 'unavailable');
  assert.equal(getCandidateAvailabilityLabel(unavailable), 'Недоступний борт');
});

test('the 30-minute safety buffer is inclusive and each side keeps its own warning source', () => {
  const candidates = buildLogistVehicleCandidates({
    estimatedEndAt: '2026-08-04T13:30:00.000Z',
    order: target,
    orders: [
      target,
      assignedOrder({ id: 'safe-before', vehicleId: 'safe', start: '2026-08-04T09:00:00.000Z', end: '2026-08-04T11:30:00.000Z' }),
      assignedOrder({ id: 'safe-next', vehicleId: 'safe', start: '2026-08-04T14:00:00.000Z', end: '2026-08-04T15:00:00.000Z' }),
      assignedOrder({ id: 'short-before', vehicleId: 'both-warning', start: '2026-08-04T09:00:00.000Z', end: '2026-08-04T11:31:00.000Z' }),
      assignedOrder({ id: 'short-next', vehicleId: 'both-warning', start: '2026-08-04T13:59:00.000Z', end: '2026-08-04T15:00:00.000Z' }),
    ],
    shifts: [],
    users: [],
    vehicles: [vehicle('safe'), vehicle('both-warning')],
  });

  const safe = candidates.find((candidate) => candidate.vehicle.id === 'safe');
  const bothWarning = candidates.find((candidate) => candidate.vehicle.id === 'both-warning');

  assert.equal(safe?.availability, 'available');
  assert.deepEqual(safe?.warningSources, []);
  assert.equal(bothWarning?.availability, 'warning');
  assert.deepEqual(bothWarning?.warningSources, ['previous_order', 'next_order']);
  assert.match(bothWarning?.reason ?? '', /29 хв запасу/);
  assert.match(bothWarning?.reason ?? '', /29 хв$/);
});

test('HTTP and mock candidates use the full-period label while preserving order duration', () => {
  const [candidate] = mapHttpLogistVehicleCandidates([{
    activeShift: null,
    availability: 'available',
    blockedReason: null,
    boardNumber: 'Борт 31',
    freeInterval: null,
    model: 'Mercedes-Benz Sprinter',
    nextOrder: null,
    plateNumber: 'AA 3131 BK',
    previousOrder: null,
    serviceClass: 'standard',
    technicalStatus: 'ready',
    vehicleId: 'vehicle-31',
    warningReasons: [],
    warningSources: [],
  }], target, 90);

  assert.equal(hasCandidateNeighborOrders(candidate), false);
  assert.equal(getCandidateAvailabilityLabel(candidate), 'Вільний на весь період');
  assert.equal(getCandidateWindowDurationMinutes(candidate), 90);
});

test('HTTP candidate cards translate backend blocker codes into logist copy', () => {
  const [candidate] = mapHttpLogistVehicleCandidates([{
    activeShift: null,
    availability: 'unavailable',
    blockedReason: 'service_class_mismatch',
    boardNumber: 'Борт 31',
    freeInterval: null,
    model: 'Mercedes-Benz Sprinter',
    nextOrder: null,
    plateNumber: 'AA 3131 BK',
    previousOrder: null,
    serviceClass: 'standard',
    technicalStatus: 'ready',
    vehicleId: 'vehicle-31',
    warningReasons: [],
    warningSources: [],
  }], { ...target, serviceClass: 'vip' }, 90);

  assert.equal(candidate.reason, 'Клас борта не відповідає класу замовлення');
  assert.equal(getCandidateBlockedReasonLabel('no_active_driver'), 'Немає активного водія на борту');
  assert.equal(getCandidateBlockedReasonLabel('new_backend_reason'), 'Борт недоступний для цього замовлення');
  assert.equal(getCandidateBlockedReasonLabel('Борт уже зайнятий'), 'Борт уже зайнятий');
});

test('HTTP candidate cards turn strict backend warning codes into Ukrainian turnaround copy', () => {
  const [candidate] = mapHttpLogistVehicleCandidates([{
    activeShift: null,
    availability: 'warning',
    blockedReason: null,
    boardNumber: 'Борт 32',
    freeInterval: null,
    model: 'Mercedes-Benz Sprinter',
    nextOrder: {
      id: 'next-order',
      orderNumber: 'PF-2026-01252',
      scheduledAt: '2026-08-04T13:59:00.000Z',
      scheduledEndAt: '2026-08-04T15:00:00.000Z',
    },
    plateNumber: 'AA 3232 BK',
    previousOrder: {
      id: 'previous-order',
      orderNumber: 'PF-2026-01247',
      scheduledAt: '2026-08-04T10:00:00.000Z',
      scheduledEndAt: '2026-08-04T11:31:00.000Z',
    },
    serviceClass: 'standard',
    technicalStatus: 'ready',
    vehicleId: 'vehicle-32',
    warningReasons: ['short_turnaround_before', 'short_turnaround_after'],
    warningSources: ['previous_order', 'next_order'],
  }], target, 90);

  assert.equal(
    candidate.reason,
    'Після попереднього рейсу залишається лише 29 хв запасу. До наступного рейсу залишається лише 29 хв',
  );
  assert.doesNotMatch(candidate.reason ?? '', /short_turnaround/);
});

test('urgent assignment exposes the active board driver and still rejects a board without one', () => {
  const activeShift = {
    driverId: 'driver-urgent',
    endedAt: null,
    endedByUserId: null,
    endReason: null,
    id: 'shift-urgent',
    startedAt: '2026-08-04T08:00:00.000Z',
    status: 'active',
    vehicleId: 'with-driver',
  };
  const candidates = buildLogistVehicleCandidates({
    estimatedEndAt: '2026-08-04T13:30:00.000Z',
    order: { ...target, priority: 'urgent' },
    orders: [target],
    shifts: [activeShift],
    users: [{ fullName: 'Олена Водій', id: 'driver-urgent', isActive: true, lastVehicleId: 'with-driver', role: 'driver' }],
    vehicles: [vehicle('with-driver'), vehicle('without-driver')],
  });

  const assignable = candidates.find((candidate) => candidate.vehicle.id === 'with-driver');
  const blocked = candidates.find((candidate) => candidate.vehicle.id === 'without-driver');

  assert.equal(assignable?.availability, 'available');
  assert.equal(assignable?.activeShift?.id, 'shift-urgent');
  assert.equal(assignable?.currentDriver?.fullName, 'Олена Водій');
  assert.equal(blocked?.availability, 'unavailable');
  assert.equal(blocked?.reason, 'Немає активного водія для термінового замовлення');
});

test('mock board screen has three available, three warning and one unavailable examples', () => {
  const vehicles = [
    vehicle('one'),
    vehicle('two'),
    { ...vehicle('three', 'repair'), id: 'three' },
    { ...vehicle('four'), id: 'logist-demo-vehicle-04' },
    { ...vehicle('five'), id: 'logist-demo-vehicle-05' },
    { ...vehicle('six'), id: 'logist-demo-vehicle-06' },
    { ...vehicle('seven'), id: 'logist-demo-vehicle-07' },
  ];
  const estimatedEndAt = '2026-08-04T13:30:00.000Z';
  const candidates = buildLogistVehicleCandidates({
    estimatedEndAt,
    order: target,
    orders: [target, ...buildMockLogistAvailabilityOrders({ estimatedEndAt, order: target })],
    shifts: [],
    users: [],
    vehicles,
  });

  assert.equal(candidates.filter((candidate) => candidate.availability === 'available').length, 3);
  assert.equal(candidates.filter((candidate) => candidate.availability === 'warning').length, 3);
  assert.equal(candidates.filter((candidate) => candidate.availability === 'unavailable').length, 1);
  assert.deepEqual(
    candidates.find((candidate) => candidate.vehicle.id === 'logist-demo-vehicle-06')?.warningSources,
    ['previous_order', 'next_order'],
  );
});

test('mock board cards always include previous and next order examples', () => {
  const vehicles = [
    vehicle('one'),
    vehicle('two'),
    { ...vehicle('three', 'repair'), id: 'three' },
    { ...vehicle('four'), id: 'logist-demo-vehicle-04' },
    { ...vehicle('five'), id: 'logist-demo-vehicle-05' },
    { ...vehicle('six'), id: 'logist-demo-vehicle-06' },
    { ...vehicle('seven', 'repair'), id: 'logist-demo-vehicle-07' },
  ];
  const estimatedEndAt = '2026-08-04T13:30:00.000Z';
  const candidates = buildLogistVehicleCandidates({
    estimatedEndAt,
    order: target,
    orders: [
      target,
      ...buildMockLogistAvailabilityOrders({
        estimatedEndAt,
        order: target,
        vehicleIds: vehicles.map(({ id }) => id),
      }),
    ],
    shifts: [],
    users: [],
    vehicles,
  });

  assert.equal(candidates.length, 7);
  for (const candidate of candidates) {
    assert.ok(candidate.previousOrder, `${candidate.vehicle.id} should show a previous order`);
    assert.ok(candidate.nextOrder, `${candidate.vehicle.id} should show a next order`);
  }
});

test('HTTP candidates use edited wizard duration and adjacent orders when freeInterval is absent', () => {
  const order = {
    ...target,
    scheduledAt: '2026-12-02T16:48:00+02:00',
    scheduledEndAt: '2026-12-02T19:48:00+02:00',
  };
  const projection = {
    activeShift: null, availability: 'warning', blockedReason: null,
    boardNumber: '31', freeInterval: null, model: 'Mercedes',
    nextOrder: {
      id: 'next', orderNumber: 'PF-2026-000263',
      scheduledAt: '2026-12-02T22:20:00+02:00',
      scheduledEndAt: '2026-12-02T23:50:00+02:00',
    },
    plateNumber: null, previousOrder: null, serviceClass: 'standard',
    technicalStatus: 'ready', vehicleId: '31',
    warningReasons: ['short_turnaround_after'], warningSources: ['next_order'],
  };
  const [candidate] = mapHttpLogistVehicleCandidates([projection], order, 315);
  assert.equal(candidate.reason, 'До наступного рейсу залишається лише 17 хв');
  assert.equal(candidate.windowStartAt, order.scheduledAt);
  assert.equal(candidate.windowEndAt, projection.nextOrder.scheduledAt);
  assert.equal(getCandidateWindowDurationMinutes(candidate), 332);

  const [withoutNeighbors] = mapHttpLogistVehicleCandidates([{
    ...projection, nextOrder: null, availability: 'available', warningReasons: [], warningSources: [],
  }], order, 315);
  assert.equal(getCandidateWindowDurationMinutes(withoutNeighbors), 315);
  const [savedDuration] = mapHttpLogistVehicleCandidates([{
    ...projection, nextOrder: null, warningReasons: [],
  }], order);
  assert.equal(getCandidateWindowDurationMinutes(savedDuration), 180);

  const freeInterval = { startAt: order.scheduledAt, endAt: order.scheduledEndAt };
  const [serverInterval] = mapHttpLogistVehicleCandidates([{ ...projection, freeInterval }], order, 315);
  assert.equal(serverInterval.windowEndAt, freeInterval.endAt);
});
