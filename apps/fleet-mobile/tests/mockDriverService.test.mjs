import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError } from '@project-fleet/api-client';

import { MockDriverService } from '../src/services/driver/mockDriverService.ts';
import { createMockFleetService } from '../src/services/fleet/mockFleetService.ts';

const DRIVER_ID = 'user-driver-1';
const READY_VEHICLE_ID = 'vehicle-12';
const REPAIR_VEHICLE_ID = 'vehicle-24';

const createDriverService = (actorId = DRIVER_ID) =>
  new MockDriverService(
    () => actorId,
    createMockFleetService({ delayMs: 0 }),
  );

test('MockDriverService protects its read model when there is no authenticated actor', async () => {
  const service = new MockDriverService(
    () => null,
    createMockFleetService({ delayMs: 0 }),
  );

  await assert.rejects(
    service.getBootstrapState(),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, 'AUTH_REQUIRED');
      assert.equal(error.status, 401);
      return true;
    },
  );
});

test('MockDriverService maps legacy business failures to structured errors', async () => {
  const service = createDriverService();

  await assert.rejects(service.startShift(REPAIR_VEHICLE_ID), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.kind, 'conflict');
    assert.equal(error.code, 'VEHICLE_NOT_READY');
    assert.equal(error.status, 409);
    assert.equal(error.retryable, false);
    return true;
  });
});

test('separate MockDriverService compositions do not share mutable fleet state', async () => {
  const first = createDriverService();
  const second = createDriverService();

  await first.startShift(READY_VEHICLE_ID);

  assert.equal((await first.getBootstrapState()).shifts.length, 1);
  assert.equal((await second.getBootstrapState()).shifts.length, 0);
});
