import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createInitialFleetSnapshot,
  createMockFleetService,
} from '../src/services/fleet/mockFleetService.ts';

const DRIVER_ID = 'user-driver-1';
const LOGIST_ID = 'user-logist-1';
const READY_VEHICLE_ID = 'vehicle-12';
const SECOND_READY_VEHICLE_ID = 'vehicle-18';
const REPAIR_VEHICLE_ID = 'vehicle-24';
const URGENT_TRIP_ID = 'trip-urgent-276';
const PLANNED_TRIP_ID = 'trip-planned-281';

const createService = (mutateSnapshot) => {
  const snapshot = createInitialFleetSnapshot();
  mutateSnapshot?.(snapshot);
  return createMockFleetService({ delayMs: 0, snapshot });
};

const seedActiveShift = (
  snapshot,
  {
    id = 'seed-shift-1',
    driverId = DRIVER_ID,
    vehicleId = READY_VEHICLE_ID,
    status = 'active',
  } = {},
) => {
  const shift = {
    id,
    driverId,
    vehicleId,
    status,
    startedAt: '2026-07-17T08:00:00.000Z',
    endedAt: status === 'completed' ? '2026-07-17T09:00:00.000Z' : null,
    endedByUserId: status === 'completed' ? driverId : null,
    endReason: status === 'completed' ? 'driver_finished' : null,
  };
  snapshot.shifts.unshift(shift);
  return shift;
};

const addUser = (snapshot, user) => {
  snapshot.users.push({
    id: user.id,
    fullName: user.fullName ?? user.id,
    role: user.role,
    isActive: user.isActive ?? true,
    lastVehicleId: user.lastVehicleId ?? null,
  });
};

const findTrip = (snapshot, tripId) =>
  snapshot.trips.find((trip) => trip.id === tripId);

const findVehicle = (snapshot, vehicleId) =>
  snapshot.vehicles.find((vehicle) => vehicle.id === vehicleId);

const expectError = async (promise, message) => {
  await assert.rejects(promise, (error) => {
    assert.equal(error instanceof Error, true);
    assert.equal(error.message, message);
    return true;
  });
};

test('initial snapshot contains deterministic demo entities and valid dates', async () => {
  const before = Date.now();
  const service = createService();
  const snapshot = await service.getSnapshot();
  const after = Date.now();

  assert.equal(snapshot.users.length, 2);
  assert.equal(snapshot.vehicles.length, 3);
  assert.equal(snapshot.shifts.length, 0);
  assert.equal(snapshot.trips.length, 3);
  assert.equal(findVehicle(snapshot, REPAIR_VEHICLE_ID).operationalStatus, 'repair');
  assert.equal(findTrip(snapshot, URGENT_TRIP_ID).status, 'pending_driver');

  for (const trip of snapshot.trips) {
    const scheduledAt = new Date(trip.scheduledAt).getTime();
    assert.equal(Number.isNaN(scheduledAt), false);
    assert.ok(scheduledAt > before);
    assert.ok(scheduledAt <= after + 181 * 60_000);
  }
});

test('snapshots are defensive copies and cannot mutate service state', async () => {
  const service = createService();
  const first = await service.getSnapshot();

  first.users[0].fullName = 'Mutated';
  first.vehicles[0].operationalStatus = 'inactive';
  first.trips[0].status = 'cancelled';
  first.users.pop();
  first.vehicles.pop();
  first.trips.pop();

  const second = await service.getSnapshot();
  assert.equal(second.users.length, 2);
  assert.equal(second.vehicles.length, 3);
  assert.equal(second.trips.length, 3);
  assert.notEqual(second.users[0].fullName, 'Mutated');
  assert.equal(second.vehicles[0].operationalStatus, 'ready');
  assert.equal(second.trips[0].status, 'pending_driver');
});

test('separate service instances never leak mutable state', async () => {
  const first = createService();
  const second = createService();

  await first.startShift(DRIVER_ID, SECOND_READY_VEHICLE_ID);

  assert.equal((await first.getSnapshot()).shifts.length, 1);
  assert.equal((await second.getSnapshot()).shifts.length, 0);
  assert.equal(
    (await second.getSnapshot()).users.find((user) => user.id === DRIVER_ID)
      .lastVehicleId,
    READY_VEHICLE_ID,
  );
});

test('startShift creates an active shift and updates lastVehicleId', async () => {
  const service = createService();
  const shift = await service.startShift(DRIVER_ID, SECOND_READY_VEHICLE_ID);
  const snapshot = await service.getSnapshot();
  const storedShift = snapshot.shifts.find((candidate) => candidate.id === shift.id);

  assert.equal(shift.driverId, DRIVER_ID);
  assert.equal(shift.vehicleId, SECOND_READY_VEHICLE_ID);
  assert.equal(shift.status, 'active');
  assert.equal(shift.endedAt, null);
  assert.equal(shift.endedByUserId, null);
  assert.equal(shift.endReason, null);
  assert.equal(Number.isNaN(Date.parse(shift.startedAt)), false);
  assert.deepEqual(storedShift, shift);
  assert.equal(snapshot.shifts[0].id, shift.id);
  assert.equal(
    snapshot.users.find((user) => user.id === DRIVER_ID).lastVehicleId,
    SECOND_READY_VEHICLE_ID,
  );
});

test('startShift generates unique ids across fast consecutive shifts', async () => {
  const service = createService((snapshot) => {
    findTrip(snapshot, URGENT_TRIP_ID).status = 'rejected';
  });

  const first = await service.startShift(DRIVER_ID, READY_VEHICLE_ID);
  await service.endShift(DRIVER_ID, first.id);
  const second = await service.startShift(DRIVER_ID, SECOND_READY_VEHICLE_ID);

  assert.notEqual(first.id, second.id);
});

test('startShift rejects every non-ready vehicle status without mutation', async (t) => {
  for (const status of ['repair', 'sanitation', 'inactive']) {
    await t.test(status, async () => {
      const service = createService((snapshot) => {
        findVehicle(snapshot, READY_VEHICLE_ID).operationalStatus = status;
      });

      await expectError(
        service.startShift(DRIVER_ID, READY_VEHICLE_ID),
        'Цей автомобіль зараз не готовий до зміни.',
      );
      assert.equal((await service.getSnapshot()).shifts.length, 0);
    });
  }
});

test('startShift validates actor role, actor activity and vehicle existence', async (t) => {
  await t.test('logist cannot start a shift', async () => {
    await expectError(
      createService().startShift(LOGIST_ID, READY_VEHICLE_ID),
      'Розпочати зміну може лише водій.',
    );
  });

  await t.test('inactive driver cannot start a shift', async () => {
    const service = createService((snapshot) => {
      snapshot.users.find((user) => user.id === DRIVER_ID).isActive = false;
    });
    await expectError(
      service.startShift(DRIVER_ID, READY_VEHICLE_ID),
      'Користувача не знайдено або його обліковий запис заблоковано.',
    );
  });

  await t.test('unknown vehicle cannot be selected', async () => {
    await expectError(
      createService().startShift(DRIVER_ID, 'missing-vehicle'),
      'Обраний автомобіль не знайдено.',
    );
  });
});

test('startShift enforces one active shift per driver', async () => {
  const service = createService();
  await service.startShift(DRIVER_ID, READY_VEHICLE_ID);

  await expectError(
    service.startShift(DRIVER_ID, SECOND_READY_VEHICLE_ID),
    'У водія вже є активна зміна.',
  );
  assert.equal((await service.getSnapshot()).shifts.length, 1);
});

test('startShift enforces one active driver per vehicle', async () => {
  const service = createService((snapshot) => {
    addUser(snapshot, { id: 'user-driver-2', role: 'driver' });
    seedActiveShift(snapshot, {
      id: 'occupied-shift',
      driverId: 'user-driver-2',
      vehicleId: READY_VEHICLE_ID,
    });
  });

  await expectError(
    service.startShift(DRIVER_ID, READY_VEHICLE_ID),
    'Цей автомобіль уже зайнятий іншим водієм.',
  );
  assert.equal((await service.getSnapshot()).shifts.length, 1);
});

test('completed historical shifts do not block a new shift', async () => {
  const service = createService((snapshot) => {
    seedActiveShift(snapshot, { status: 'completed' });
  });

  const shift = await service.startShift(DRIVER_ID, SECOND_READY_VEHICLE_ID);
  assert.equal(shift.status, 'active');
  assert.equal((await service.getSnapshot()).shifts.length, 2);
});

test('driver can end own shift when only planned or terminal trips remain', async () => {
  const service = createService((snapshot) => {
    seedActiveShift(snapshot);
    findTrip(snapshot, URGENT_TRIP_ID).status = 'rejected';
  });

  const ended = await service.endShift(DRIVER_ID, 'seed-shift-1');
  const snapshot = await service.getSnapshot();

  assert.equal(ended.status, 'completed');
  assert.equal(ended.endedByUserId, DRIVER_ID);
  assert.equal(ended.endReason, 'driver_finished');
  assert.equal(Number.isNaN(Date.parse(ended.endedAt)), false);
  assert.equal(findTrip(snapshot, PLANNED_TRIP_ID).status, 'assigned');
});

test('driver endShift is blocked by every active business state', async (t) => {
  const cases = [
    { name: 'pending urgent decision', priority: 'urgent', status: 'pending_driver' },
    { name: 'accepted urgent', priority: 'urgent', status: 'assigned' },
    { name: 'departed to pickup', priority: 'planned', status: 'departed_to_pickup' },
    { name: 'arrived pickup', priority: 'planned', status: 'arrived_pickup' },
    {
      name: 'departed to destination',
      priority: 'planned',
      status: 'departed_to_destination',
    },
  ];

  for (const testCase of cases) {
    await t.test(testCase.name, async () => {
      const service = createService((snapshot) => {
        seedActiveShift(snapshot);
        for (const trip of snapshot.trips.filter(
          (candidate) => candidate.vehicleId === READY_VEHICLE_ID,
        )) {
          trip.status = 'completed';
        }
        const blockingTrip = findTrip(snapshot, URGENT_TRIP_ID);
        blockingTrip.priority = testCase.priority;
        blockingTrip.status = testCase.status;
      });

      await expectError(
        service.endShift(DRIVER_ID, 'seed-shift-1'),
        'Неможливо завершити зміну під час активного рейсу або очікування термінового рішення.',
      );
      assert.equal(
        (await service.getSnapshot()).shifts[0].status,
        'active',
      );
    });
  }
});

test('terminal trip states never block driver shift completion', async (t) => {
  for (const status of ['completed', 'cancelled', 'rejected', 'reassignment']) {
    await t.test(status, async () => {
      const service = createService((snapshot) => {
        seedActiveShift(snapshot);
        for (const trip of snapshot.trips.filter(
          (candidate) => candidate.vehicleId === READY_VEHICLE_ID,
        )) {
          trip.status = status;
        }
      });

      assert.equal(
        (await service.endShift(DRIVER_ID, 'seed-shift-1')).status,
        'completed',
      );
    });
  }
});

test('logist and admin can force-end a shift even with blocking trips', async (t) => {
  for (const actor of [
    { id: LOGIST_ID, role: 'logist' },
    { id: 'user-admin-1', role: 'admin' },
  ]) {
    await t.test(actor.role, async () => {
      const service = createService((snapshot) => {
        if (actor.role === 'admin') {
          addUser(snapshot, actor);
        }
        seedActiveShift(snapshot);
      });

      const ended = await service.endShift(actor.id, 'seed-shift-1');
      assert.equal(ended.status, 'completed');
      assert.equal(ended.endedByUserId, actor.id);
      assert.equal(ended.endReason, 'logist_forced');
    });
  }
});

test('endShift validates permissions, shift existence and current status', async (t) => {
  await t.test('driver cannot end another driver shift', async () => {
    const service = createService((snapshot) => {
      addUser(snapshot, { id: 'user-driver-2', role: 'driver' });
      seedActiveShift(snapshot, { driverId: 'user-driver-2' });
    });
    await expectError(
      service.endShift(DRIVER_ID, 'seed-shift-1'),
      'Недостатньо прав для завершення цієї зміни.',
    );
  });

  await t.test('dispatcher cannot force-end a shift', async () => {
    const service = createService((snapshot) => {
      addUser(snapshot, { id: 'user-dispatcher-1', role: 'dispatcher' });
      seedActiveShift(snapshot);
    });
    await expectError(
      service.endShift('user-dispatcher-1', 'seed-shift-1'),
      'Недостатньо прав для завершення цієї зміни.',
    );
  });

  await t.test('missing shift is rejected', async () => {
    await expectError(
      createService().endShift(DRIVER_ID, 'missing-shift'),
      'Активну зміну не знайдено.',
    );
  });

  await t.test('completed shift is rejected', async () => {
    const service = createService((snapshot) => {
      seedActiveShift(snapshot, { status: 'completed' });
    });
    await expectError(
      service.endShift(DRIVER_ID, 'seed-shift-1'),
      'Активну зміну не знайдено.',
    );
  });
});

test('acceptUrgentTrip changes only a pending urgent trip', async () => {
  const service = createService((snapshot) => seedActiveShift(snapshot));
  const before = await service.getSnapshot();
  const original = findTrip(before, URGENT_TRIP_ID);
  const accepted = await service.acceptUrgentTrip(DRIVER_ID, URGENT_TRIP_ID);
  const after = await service.getSnapshot();

  assert.equal(accepted.status, 'assigned');
  assert.equal(accepted.priority, 'urgent');
  assert.equal(accepted.pickupAddress, original.pickupAddress);
  assert.equal(findTrip(after, URGENT_TRIP_ID).status, 'assigned');
  assert.equal(findTrip(after, PLANNED_TRIP_ID).status, 'assigned');
});

test('rejectUrgentTrip stores reason and trims an optional comment', async () => {
  const service = createService((snapshot) => seedActiveShift(snapshot));
  const rejected = await service.rejectUrgentTrip(
    DRIVER_ID,
    URGENT_TRIP_ID,
    'other',
    '  Перевищена вага  ',
  );

  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.rejectionReason, 'other');
  assert.equal(rejected.rejectionComment, 'Перевищена вага');
});

test('rejectUrgentTrip accepts timeout without a comment', async () => {
  const service = createService((snapshot) => seedActiveShift(snapshot));
  const rejected = await service.rejectUrgentTrip(
    DRIVER_ID,
    URGENT_TRIP_ID,
    'timeout',
  );

  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.rejectionReason, 'timeout');
  assert.equal(rejected.rejectionComment, null);
});

test('rejectUrgentTrip requires a non-empty comment for other and is atomic', async () => {
  const service = createService((snapshot) => seedActiveShift(snapshot));

  await expectError(
    service.rejectUrgentTrip(DRIVER_ID, URGENT_TRIP_ID, 'other', '   '),
    'Для іншої причини додайте короткий коментар.',
  );

  const trip = findTrip(await service.getSnapshot(), URGENT_TRIP_ID);
  assert.equal(trip.status, 'pending_driver');
  assert.equal(trip.rejectionReason, null);
  assert.equal(trip.rejectionComment, null);
});

test('urgent decisions validate role, active shift, vehicle and trip state', async (t) => {
  await t.test('only a driver can decide', async () => {
    await expectError(
      createService().acceptUrgentTrip(LOGIST_ID, URGENT_TRIP_ID),
      'Ця дія доступна лише водієві.',
    );
  });

  await t.test('driver needs an active shift', async () => {
    await expectError(
      createService().acceptUrgentTrip(DRIVER_ID, URGENT_TRIP_ID),
      'Активну зміну водія не знайдено.',
    );
  });

  await t.test('trip must belong to active vehicle', async () => {
    const service = createService((snapshot) =>
      seedActiveShift(snapshot, { vehicleId: SECOND_READY_VEHICLE_ID }),
    );
    await expectError(
      service.acceptUrgentTrip(DRIVER_ID, URGENT_TRIP_ID),
      'Рейс не належить активному борту водія.',
    );
  });

  await t.test('planned trip cannot be accepted as urgent', async () => {
    const service = createService((snapshot) => seedActiveShift(snapshot));
    await expectError(
      service.acceptUrgentTrip(DRIVER_ID, PLANNED_TRIP_ID),
      'Цей рейс не очікує рішення водія.',
    );
  });

  await t.test('accepted urgent trip cannot be decided twice', async () => {
    const service = createService((snapshot) => seedActiveShift(snapshot));
    await service.acceptUrgentTrip(DRIVER_ID, URGENT_TRIP_ID);
    await expectError(
      service.acceptUrgentTrip(DRIVER_ID, URGENT_TRIP_ID),
      'Цей рейс не очікує рішення водія.',
    );
    await expectError(
      service.rejectUrgentTrip(DRIVER_ID, URGENT_TRIP_ID, 'cannot_complete'),
      'Цей рейс уже не очікує рішення водія.',
    );
  });
});

test('advanceTrip follows exactly the four allowed transitions', async () => {
  const service = createService((snapshot) => seedActiveShift(snapshot));
  const expectedStatuses = [
    'departed_to_pickup',
    'arrived_pickup',
    'departed_to_destination',
    'completed',
  ];

  for (const expectedStatus of expectedStatuses) {
    const trip = await service.advanceTrip(DRIVER_ID, PLANNED_TRIP_ID);
    assert.equal(trip.status, expectedStatus);
    if (expectedStatus === 'completed') {
      assert.equal(Number.isNaN(Date.parse(trip.completedAt)), false);
    } else {
      assert.equal(trip.completedAt, null);
    }
  }

  assert.equal(
    findTrip(await service.getSnapshot(), PLANNED_TRIP_ID).status,
    'completed',
  );
});

test('advanceTrip rejects terminal and non-actionable statuses without mutation', async (t) => {
  for (const status of [
    'pending_driver',
    'completed',
    'rejected',
    'reassignment',
    'cancelled',
  ]) {
    await t.test(status, async () => {
      const service = createService((snapshot) => {
        seedActiveShift(snapshot);
        findTrip(snapshot, PLANNED_TRIP_ID).status = status;
      });
      await expectError(
        service.advanceTrip(DRIVER_ID, PLANNED_TRIP_ID),
        'Для поточного стану рейсу немає наступної дії.',
      );
      assert.equal(
        findTrip(await service.getSnapshot(), PLANNED_TRIP_ID).status,
        status,
      );
    });
  }
});

test('advanceTrip cannot start a second trip while the vehicle is already en route', async () => {
  const service = createService((snapshot) => {
    seedActiveShift(snapshot);
    findTrip(snapshot, URGENT_TRIP_ID).status = 'departed_to_pickup';
    findTrip(snapshot, PLANNED_TRIP_ID).status = 'assigned';
  });

  await expectError(
    service.advanceTrip(DRIVER_ID, PLANNED_TRIP_ID),
    'Спочатку завершіть поточний рейс цього борта.',
  );
  assert.equal(
    findTrip(await service.getSnapshot(), PLANNED_TRIP_ID).status,
    'assigned',
  );
});

test('reportBreakdown atomically closes shift, repairs vehicle and reassigns unfinished trips', async () => {
  const service = createService((snapshot) => {
    seedActiveShift(snapshot);
    snapshot.trips.push(
      {
        ...findTrip(snapshot, PLANNED_TRIP_ID),
        id: 'trip-completed',
        status: 'completed',
      },
      {
        ...findTrip(snapshot, PLANNED_TRIP_ID),
        id: 'trip-cancelled',
        status: 'cancelled',
      },
      {
        ...findTrip(snapshot, PLANNED_TRIP_ID),
        id: 'trip-rejected',
        status: 'rejected',
      },
    );
  });

  const ended = await service.reportBreakdown(
    DRIVER_ID,
    'seed-shift-1',
    'engine',
  );
  const snapshot = await service.getSnapshot();

  assert.equal(ended.status, 'completed');
  assert.equal(ended.endReason, 'breakdown');
  assert.equal(ended.endedByUserId, DRIVER_ID);
  assert.equal(findVehicle(snapshot, READY_VEHICLE_ID).operationalStatus, 'repair');
  assert.equal(findVehicle(snapshot, SECOND_READY_VEHICLE_ID).operationalStatus, 'ready');
  assert.equal(findTrip(snapshot, URGENT_TRIP_ID).status, 'reassignment');
  assert.equal(findTrip(snapshot, PLANNED_TRIP_ID).status, 'reassignment');
  assert.equal(findTrip(snapshot, 'trip-completed').status, 'completed');
  assert.equal(findTrip(snapshot, 'trip-cancelled').status, 'cancelled');
  assert.equal(findTrip(snapshot, 'trip-rejected').status, 'rejected');
  assert.equal(findTrip(snapshot, 'trip-planned-284').status, 'assigned');
});

test('urgent board-problem report rejects the pending offer and closes its shift in one operation', async () => {
  const calls = [];
  const snapshot = createInitialFleetSnapshot();
  seedActiveShift(snapshot);
  const service = createMockFleetService({
    delayMs: 0,
    hooks: {
      onUrgentTripVehicleProblem: (trip, shift, input) => {
        calls.push({ input, shift, trip });
      },
    },
    snapshot,
  });

  const ended = await service.reportUrgentTripVehicleProblem(
    DRIVER_ID,
    URGENT_TRIP_ID,
    'engine',
  );
  const result = await service.getSnapshot();

  assert.equal(ended.status, 'completed');
  assert.equal(ended.endReason, 'breakdown');
  assert.equal(findVehicle(result, READY_VEHICLE_ID).operationalStatus, 'repair');
  assert.equal(findTrip(result, URGENT_TRIP_ID).status, 'rejected');
  assert.equal(findTrip(result, URGENT_TRIP_ID).rejectionReason, 'vehicle_problem');
  assert.equal(findTrip(result, PLANNED_TRIP_ID).status, 'reassignment');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].input.reason, 'engine');
  assert.equal(calls[0].trip.id, URGENT_TRIP_ID);
});

test('urgent board-problem report validates an other breakdown comment before mutations', async () => {
  const service = createService((snapshot) => seedActiveShift(snapshot));
  const before = await service.getSnapshot();

  await expectError(
    service.reportUrgentTripVehicleProblem(DRIVER_ID, URGENT_TRIP_ID, 'other', '  '),
    'Для іншої причини додайте короткий коментар.',
  );

  assert.deepEqual(await service.getSnapshot(), before);
});

test('reportBreakdown validates other comment before mutating any entity', async () => {
  const service = createService((snapshot) => seedActiveShift(snapshot));
  const before = await service.getSnapshot();

  await expectError(
    service.reportBreakdown(DRIVER_ID, 'seed-shift-1', 'other', '   '),
    'Для іншої причини додайте короткий коментар.',
  );

  assert.deepEqual(await service.getSnapshot(), before);
});

test('reportBreakdown validates actor, ownership and active shift state', async (t) => {
  await t.test('logist cannot report driver breakdown', async () => {
    const service = createService((snapshot) => seedActiveShift(snapshot));
    await expectError(
      service.reportBreakdown(LOGIST_ID, 'seed-shift-1', 'engine'),
      'Повідомити про поломку може лише водій активної зміни.',
    );
  });

  await t.test('driver cannot report another driver breakdown', async () => {
    const service = createService((snapshot) => {
      addUser(snapshot, { id: 'user-driver-2', role: 'driver' });
      seedActiveShift(snapshot, { driverId: 'user-driver-2' });
    });
    await expectError(
      service.reportBreakdown(DRIVER_ID, 'seed-shift-1', 'engine'),
      'Повідомити про поломку може лише водій активної зміни.',
    );
  });

  await t.test('completed shift cannot report another breakdown', async () => {
    const service = createService((snapshot) => {
      seedActiveShift(snapshot, { status: 'completed' });
    });
    await expectError(
      service.reportBreakdown(DRIVER_ID, 'seed-shift-1', 'engine'),
      'Зміну вже завершено.',
    );
  });
});

test('a repaired vehicle cannot be accepted for a later shift', async () => {
  const service = createService((snapshot) => seedActiveShift(snapshot));
  await service.reportBreakdown(DRIVER_ID, 'seed-shift-1', 'wheel');

  await expectError(
    service.startShift(DRIVER_ID, READY_VEHICLE_ID),
    'Цей автомобіль зараз не готовий до зміни.',
  );
});

test('driver active shift survives repeated snapshot reads on the same service', async () => {
  const service = createService();
  await service.getSnapshot();
  const started = await service.startShift(DRIVER_ID, SECOND_READY_VEHICLE_ID);
  await service.getSnapshot();

  const activeShift = (await service.getSnapshot()).shifts.find(
    (shift) => shift.driverId === DRIVER_ID && shift.status === 'active',
  );
  assert.equal(activeShift.id, started.id);
});

test('concurrent advance calls must never skip two trip states', async () => {
  const service = createMockFleetService({
    delayMs: 10,
    snapshot: (() => {
      const snapshot = createInitialFleetSnapshot();
      seedActiveShift(snapshot);
      return snapshot;
    })(),
  });

  const results = await Promise.allSettled([
    service.advanceTrip(DRIVER_ID, PLANNED_TRIP_ID),
    service.advanceTrip(DRIVER_ID, PLANNED_TRIP_ID),
  ]);
  const trip = findTrip(await service.getSnapshot(), PLANNED_TRIP_ID);

  assert.equal(trip.status, 'departed_to_pickup');
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
});

test('concurrent urgent decisions produce exactly one terminal decision', async () => {
  const service = createMockFleetService({
    delayMs: 10,
    snapshot: (() => {
      const snapshot = createInitialFleetSnapshot();
      seedActiveShift(snapshot);
      return snapshot;
    })(),
  });

  const results = await Promise.allSettled([
    service.acceptUrgentTrip(DRIVER_ID, URGENT_TRIP_ID),
    service.rejectUrgentTrip(DRIVER_ID, URGENT_TRIP_ID, 'timeout'),
  ]);
  const trip = findTrip(await service.getSnapshot(), URGENT_TRIP_ID);

  assert.ok(trip.status === 'assigned' || trip.status === 'rejected');
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
});
