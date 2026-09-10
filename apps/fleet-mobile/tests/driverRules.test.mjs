import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getCurrentTrip,
  getDriverTrips,
  getOtherVehicles,
  getPlanTripSections,
  getPendingUrgentTrip,
  getPlanTrips,
  getShiftEndBlockingReason,
  isVehicleAvailable,
} from '../src/features/driver/driverSelectors.ts';
import {
  buildDriverShiftJournal,
  driverTripStatusLabel,
  formatDateTime,
  getDispatcherCommentLabel,
  formatShiftDuration,
  formatTime,
  getNavigationAddress,
  getNavigationLabel,
  getTripProgress,
  getUrgentDecisionSecondsLeft,
  tripActionCopy,
} from '../src/features/driver/driverUtils.ts';
import { shouldPlayDriverUrgentTripAlert } from '../src/features/driver/driverUrgentTripAlert.ts';
import {
  createInitialFleetSnapshot,
  createMockFleetService,
} from '../src/services/fleet/mockFleetService.ts';

const DRIVER_ID = 'user-driver-1';

const allTripStatuses = [
  'pending_driver',
  'assigned',
  'departed_to_pickup',
  'arrived_pickup',
  'departed_to_destination',
  'completed',
  'rejected',
  'reassignment',
  'cancelled',
];

const activeShift = {
  id: 'shift-active',
  driverId: 'user-driver-1',
  vehicleId: 'vehicle-12',
  status: 'active',
  startedAt: '2026-07-17T08:00:00.000Z',
  endedAt: null,
  endedByUserId: null,
  endReason: null,
};

const createTrip = (overrides = {}) => ({
  ...createInitialFleetSnapshot().trips[1],
  ...overrides,
});

test('getDriverTrips returns no trips without an active driver shift', () => {
  assert.deepEqual(getDriverTrips(createInitialFleetSnapshot().trips, undefined), []);
});

test('getDriverTrips keeps current vehicle trips and hides rejected/reassigned/cancelled', () => {
  const visible = createTrip({ id: 'visible', status: 'assigned' });
  const completed = createTrip({ id: 'completed', status: 'completed' });
  const otherVehicle = createTrip({
    id: 'other-vehicle',
    vehicleId: 'vehicle-18',
  });
  const hidden = ['rejected', 'reassignment', 'cancelled'].map((status) =>
    createTrip({ id: `hidden-${status}`, status }),
  );

  const result = getDriverTrips(
    [visible, completed, otherVehicle, ...hidden],
    activeShift,
  );

  assert.deepEqual(
    result.map((trip) => trip.id),
    ['visible', 'completed'],
  );
});

test('getPendingUrgentTrip returns only urgent pending_driver assignment', () => {
  const plannedPending = createTrip({
    id: 'planned-pending',
    priority: 'planned',
    status: 'pending_driver',
  });
  const urgentAssigned = createTrip({
    id: 'urgent-assigned',
    priority: 'urgent',
    status: 'assigned',
  });
  const urgentPending = createTrip({
    id: 'urgent-pending',
    priority: 'urgent',
    status: 'pending_driver',
  });

  assert.equal(
    getPendingUrgentTrip([plannedPending, urgentAssigned, urgentPending]).id,
    'urgent-pending',
  );
  assert.equal(getPendingUrgentTrip([plannedPending, urgentAssigned]), undefined);
});

test('urgent alert runs only for an active pending offer and ignores a minimized card', () => {
  const pendingUrgent = createTrip({
    id: 'urgent-pending',
    priority: 'urgent',
    status: 'pending_driver',
  });

  assert.equal(
    shouldPlayDriverUrgentTripAlert({
      appState: 'active',
      closingTripId: null,
      trip: pendingUrgent,
    }),
    true,
  );
  assert.equal(
    shouldPlayDriverUrgentTripAlert({
      appState: 'background',
      closingTripId: null,
      trip: pendingUrgent,
    }),
    false,
  );
  assert.equal(
    shouldPlayDriverUrgentTripAlert({
      appState: 'active',
      closingTripId: pendingUrgent.id,
      trip: pendingUrgent,
    }),
    false,
  );
  assert.equal(
    shouldPlayDriverUrgentTripAlert({
      appState: 'active',
      closingTripId: 'previous-urgent-trip',
      trip: pendingUrgent,
    }),
    true,
  );
  assert.equal(
    shouldPlayDriverUrgentTripAlert({
      appState: 'active',
      closingTripId: null,
      trip: null,
    }),
    false,
  );
  assert.equal(
    shouldPlayDriverUrgentTripAlert({
      appState: 'active',
      closingTripId: null,
      trip: { ...pendingUrgent, status: 'assigned' },
    }),
    false,
  );
});

test('current trip priority is started, then nearest assigned time regardless of priority', async (t) => {
  const earlyPlanned = createTrip({
    id: 'early-planned',
    priority: 'planned',
    status: 'assigned',
    scheduledAt: '2026-07-17T09:00:00.000Z',
  });
  const latePlanned = createTrip({
    id: 'late-planned',
    priority: 'planned',
    status: 'assigned',
    scheduledAt: '2026-07-17T12:00:00.000Z',
  });
  const urgent = createTrip({
    id: 'accepted-urgent',
    priority: 'urgent',
    status: 'assigned',
    scheduledAt: '2026-07-17T13:00:00.000Z',
  });
  const started = createTrip({
    id: 'started',
    priority: 'planned',
    status: 'arrived_pickup',
    scheduledAt: '2026-07-17T14:00:00.000Z',
  });

  await t.test('started wins over every assignment', () => {
    assert.equal(
      getCurrentTrip([latePlanned, urgent, earlyPlanned, started]).id,
      'started',
    );
  });

  await t.test('earlier planned trip wins over a later accepted urgent trip', () => {
    assert.equal(
      getCurrentTrip([latePlanned, urgent, earlyPlanned]).id,
      'early-planned',
    );
  });

  await t.test('nearest assigned trip wins when there is no started trip', () => {
    assert.equal(getCurrentTrip([latePlanned, earlyPlanned]).id, 'early-planned');
  });

  await t.test('pending and completed trips never become current', () => {
    assert.equal(
      getCurrentTrip([
        createTrip({ status: 'pending_driver' }),
        createTrip({ status: 'completed' }),
      ]),
      undefined,
    );
  });
});

test('plan excludes current and pending urgent but retains other and completed trips', () => {
  const current = createTrip({ id: 'current' });
  const pending = createTrip({ id: 'pending', status: 'pending_driver' });
  const planned = createTrip({ id: 'planned' });
  const completed = createTrip({ id: 'completed', status: 'completed' });

  assert.deepEqual(
    getPlanTrips([current, pending, planned, completed], current).map(
      (trip) => trip.id,
    ),
    ['planned', 'completed'],
  );
});

test('driver plan sections put awaiting trips before completed trips and omit empty groups', () => {
  const lateAwaiting = createTrip({
    id: 'late-awaiting',
    scheduledAt: '2026-07-17T12:00:00.000Z',
    status: 'assigned',
  });
  const earlyAwaiting = createTrip({
    id: 'early-awaiting',
    scheduledAt: '2026-07-17T09:00:00.000Z',
    status: 'assigned',
  });
  const completed = createTrip({
    id: 'completed',
    scheduledAt: '2026-07-17T08:00:00.000Z',
    status: 'completed',
  });

  assert.deepEqual(
    getPlanTripSections([lateAwaiting, completed, earlyAwaiting]).map(
      (section) => [section.key, section.trips.map((trip) => trip.id)],
    ),
    [
      ['awaiting', ['early-awaiting', 'late-awaiting']],
      ['completed', ['completed']],
    ],
  );
  assert.deepEqual(
    getPlanTripSections([completed]).map((section) => section.key),
    ['completed'],
  );
});

test('shift end reason identifies every blocking state with actionable copy', async (t) => {
  const cases = [
    {
      status: 'pending_driver',
      priority: 'urgent',
      expected: 'Спочатку прийміть або відхиліть терміновий рейс № TEST.',
    },
    {
      status: 'assigned',
      priority: 'urgent',
      expected:
        'Терміновий рейс № TEST уже прийнято. Почніть і завершіть його або зверніться до логіста.',
    },
    ...['departed_to_pickup', 'arrived_pickup', 'departed_to_destination'].map(
      (status) => ({
        status,
        priority: 'planned',
        expected:
          'Рейс № TEST уже виконується. Завершіть його або зверніться до логіста.',
      }),
    ),
  ];

  for (const testCase of cases) {
    await t.test(testCase.status, () => {
      assert.equal(
        getShiftEndBlockingReason([
          createTrip({
            orderNumber: '№ TEST',
            status: testCase.status,
            priority: testCase.priority,
          }),
        ]),
        testCase.expected,
      );
    });
  }
});

test('future planned and terminal trips do not block shift end', async (t) => {
  for (const status of ['assigned', 'completed', 'rejected', 'reassignment', 'cancelled']) {
    await t.test(status, () => {
      assert.equal(
        getShiftEndBlockingReason([
          createTrip({ priority: 'planned', status }),
        ]),
        null,
      );
    });
  }
});

test('rejected urgent trip leaves driver on an interactive non-blocking trip state', async () => {
  const snapshot = createInitialFleetSnapshot();
  snapshot.shifts.unshift(activeShift);
  const service = createMockFleetService({ delayMs: 0, snapshot });

  await service.rejectUrgentTrip(DRIVER_ID, 'trip-urgent-276', 'cannot_complete');

  const nextSnapshot = await service.getSnapshot();
  const driverTrips = getDriverTrips(nextSnapshot.trips, activeShift);
  const currentTrip = getCurrentTrip(driverTrips);

  assert.equal(
    nextSnapshot.trips.find((trip) => trip.id === 'trip-urgent-276').status,
    'rejected',
  );
  assert.equal(getPendingUrgentTrip(driverTrips), undefined);
  assert.equal(getShiftEndBlockingReason(driverTrips), null);
  assert.equal(currentTrip.id, 'trip-planned-281');
  assert.deepEqual(
    getPlanTrips(driverTrips, currentTrip).map((trip) => trip.id),
    [],
  );
});

test('last vehicle is excluded from other vehicles for every operational state', async (t) => {
  for (const status of ['ready', 'repair', 'sanitation', 'inactive']) {
    await t.test(status, () => {
      const snapshot = createInitialFleetSnapshot();
      const lastVehicle = snapshot.vehicles[0];
      lastVehicle.operationalStatus = status;
      const otherVehicles = getOtherVehicles(snapshot.vehicles, lastVehicle.id);

      assert.equal(otherVehicles.some((vehicle) => vehicle.id === lastVehicle.id), false);
      assert.equal(otherVehicles.length, snapshot.vehicles.length - 1);
    });
  }
});

test('missing, null or unknown lastVehicleId leaves the complete fleet list', async (t) => {
  for (const lastVehicleId of [null, undefined, 'missing-vehicle']) {
    await t.test(String(lastVehicleId), () => {
      const vehicles = createInitialFleetSnapshot().vehicles;
      assert.deepEqual(getOtherVehicles(vehicles, lastVehicleId), vehicles);
    });
  }
});

test('vehicle availability requires ready status, no active shift and no assignment to another driver', async (t) => {
  const readyVehicle = createInitialFleetSnapshot().vehicles[0];

  await t.test('ready and free', () => {
    assert.equal(isVehicleAvailable(readyVehicle, []), true);
  });

  await t.test('occupied by active shift', () => {
    assert.equal(isVehicleAvailable(readyVehicle, [activeShift]), false);
  });

  await t.test('assigned board is available only to its assigned driver', () => {
    const assignedVehicle = {
      ...readyVehicle,
      assignedDriverId: DRIVER_ID,
    };

    assert.equal(isVehicleAvailable(assignedVehicle, [], DRIVER_ID), true);
    assert.equal(isVehicleAvailable(assignedVehicle, [], 'other-driver'), false);
    assert.equal(isVehicleAvailable(assignedVehicle, []), false);
  });

  await t.test('completed historical shift does not occupy vehicle', () => {
    assert.equal(
      isVehicleAvailable(readyVehicle, [
        {
          ...activeShift,
          status: 'completed',
          endedAt: '2026-07-17T10:00:00.000Z',
          endedByUserId: DRIVER_ID,
          endReason: 'driver_finished',
        },
      ]),
      true,
    );
  });

  for (const status of ['repair', 'sanitation', 'inactive']) {
    await t.test(status, () => {
      assert.equal(
        isVehicleAvailable({ ...readyVehicle, operationalStatus: status }, []),
        false,
      );
    });
  }
});

test('every shared trip status has a non-empty driver label', () => {
  assert.deepEqual(Object.keys(driverTripStatusLabel).sort(), [...allTripStatuses].sort());
  for (const status of allTripStatuses) {
    assert.equal(typeof driverTripStatusLabel[status], 'string');
    assert.ok(driverTripStatusLabel[status].length > 0);
  }
});

test('dispatcher comment keeps non-empty text and labels missing or blank values', () => {
  assert.equal(getDispatcherCommentLabel('Зателефонувати за 10 хвилин.'), 'Зателефонувати за 10 хвилин.');
  assert.equal(getDispatcherCommentLabel('  Вхід з двору  '), 'Вхід з двору');
  assert.equal(getDispatcherCommentLabel(''), 'Не вказано');
  assert.equal(getDispatcherCommentLabel('   '), 'Не вказано');
  assert.equal(getDispatcherCommentLabel(null), 'Не вказано');
  assert.equal(getDispatcherCommentLabel(undefined), 'Не вказано');
});

test('trip actions exist only for the four sequential transitions', () => {
  assert.deepEqual(Object.keys(tripActionCopy), [
    'assigned',
    'departed_to_pickup',
    'arrived_pickup',
    'departed_to_destination',
  ]);
  for (const action of Object.values(tripActionCopy)) {
    assert.ok(action.label.length > 0);
    assert.ok(action.confirmation.endsWith('?'));
  }
});

test('trip progress maps the full route and defaults non-route states to zero', () => {
  const expected = {
    pending_driver: 0,
    assigned: 0,
    departed_to_pickup: 1,
    arrived_pickup: 2,
    departed_to_destination: 3,
    completed: 4,
    rejected: 0,
    reassignment: 0,
    cancelled: 0,
  };

  for (const [status, progress] of Object.entries(expected)) {
    assert.equal(getTripProgress(status), progress);
  }
});

test('navigation target switches from pickup to destination at arrived_pickup', async (t) => {
  for (const status of ['assigned', 'departed_to_pickup']) {
    await t.test(`${status} uses pickup`, () => {
      const trip = createTrip({ status });
      assert.equal(getNavigationAddress(trip), trip.pickupAddress);
      assert.equal(getNavigationLabel(trip), 'Відкрити подачу в навігаторі');
    });
  }

  for (const status of ['arrived_pickup', 'departed_to_destination', 'completed']) {
    await t.test(`${status} uses destination`, () => {
      const trip = createTrip({ status });
      assert.equal(getNavigationAddress(trip), trip.destinationAddress);
      assert.equal(getNavigationLabel(trip), 'Відкрити доставку в навігаторі');
    });
  }
});

test('date formatting is pinned to Europe/Kyiv instead of device timezone', () => {
  const winterUtc = '2026-01-15T09:30:00.000Z';
  const summerUtc = '2026-07-15T09:30:00.000Z';

  assert.match(formatTime(winterUtc), /11:30/);
  assert.match(formatTime(summerUtc), /12:30/);
  assert.match(formatDateTime(winterUtc), /15\.01/);
  assert.match(formatDateTime(winterUtc), /11:30/);
});

test('shift duration handles minutes, hours and future timestamps', () => {
  const startedAt = '2026-07-17T08:00:00.000Z';

  assert.equal(
    formatShiftDuration(startedAt, Date.parse('2026-07-17T08:42:59.000Z')),
    '42 хв',
  );
  assert.equal(
    formatShiftDuration(startedAt, Date.parse('2026-07-17T10:07:00.000Z')),
    '2 год 7 хв',
  );
  assert.equal(
    formatShiftDuration(startedAt, Date.parse('2026-07-17T07:59:00.000Z')),
    '0 хв',
  );
});

test('driver shift journal shows start and finish events from shift records', () => {
  const vehicles = [
    {
      assignedDriverId: null,
      boardNumber: 'Mercedes Sprinter',
      id: 'vehicle-12',
      model: 'Стандартний',
      operationalStatus: 'ready',
      plateNumber: 'AA 1020 BK',
      supportsStandard: true,
      supportsXl: false,
    },
  ];
  const entries = buildDriverShiftJournal(
    [
      {
        ...activeShift,
        endedAt: '2026-07-17T15:00:00.000Z',
        endReason: 'driver_finished',
        status: 'completed',
      },
    ],
    vehicles,
    DRIVER_ID,
  );

  assert.deepEqual(
    entries.map((entry) => entry.title),
    ['Зміну завершено', 'Зміну розпочато'],
  );
  assert.equal(entries[0].timeLabel, '17.07, 18:00');
  assert.equal(entries[0].vehicleLabel, 'Mercedes Sprinter · AA 1020 BK');
  assert.equal(entries[0].tone, 'success');
  assert.equal(entries[1].timeLabel, '17.07, 11:00');
  assert.equal(entries[1].vehicleLabel, 'Mercedes Sprinter · AA 1020 BK');
  assert.equal(entries[1].tone, 'info');
});

test('driver shift journal keeps active shift start and explains breakdown completion', () => {
  const vehicles = createInitialFleetSnapshot().vehicles;
  const entries = buildDriverShiftJournal(
    [
      activeShift,
      {
        ...activeShift,
        endedAt: '2026-07-17T12:30:00.000Z',
        endReason: 'breakdown',
        id: 'shift-breakdown',
        startedAt: '2026-07-17T10:00:00.000Z',
        status: 'completed',
      },
    ],
    vehicles,
    DRIVER_ID,
  );

  assert.deepEqual(
    entries.map((entry) => entry.title),
    ['Зміну завершено достроково', 'Зміну розпочато', 'Зміну розпочато'],
  );
  assert.equal(entries[0].note, 'Причина: поломка автомобіля');
  assert.equal(entries[0].tone, 'warning');
  assert.equal(entries.some((entry) => entry.title === 'breakdown'), false);
  assert.equal(entries.some((entry) => entry.title === 'force_ended'), false);
});

test('urgent decision countdown uses an absolute deadline and safe boundaries', () => {
  const deadlineAt = Date.parse('2026-07-17T10:01:30.000Z');

  assert.equal(
    getUrgentDecisionSecondsLeft(
      deadlineAt,
      Date.parse('2026-07-17T10:00:00.000Z'),
    ),
    90,
  );
  assert.equal(getUrgentDecisionSecondsLeft(deadlineAt, deadlineAt - 1), 1);
  assert.equal(getUrgentDecisionSecondsLeft(deadlineAt, deadlineAt), 0);
  assert.equal(getUrgentDecisionSecondsLeft(deadlineAt, deadlineAt + 60_000), 0);
});
