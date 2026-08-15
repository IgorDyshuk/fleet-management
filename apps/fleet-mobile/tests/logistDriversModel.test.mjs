import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createLogistDriverResourceItems,
  getLogistDriverSections,
  getLogistDriversSummary,
} from '../src/features/logist/logistDriversModel.ts';

const driver = (id, status, overrides = {}) => ({
  avatarUrl: null,
  email: `${id}@fleet.test`,
  fullName: `Водій ${id}`,
  id,
  phone: null,
  role: 'driver',
  status,
  ...overrides,
});

const vehicle = (id, driverId, active = true) => ({
  activeShift: active
    ? { id: `shift-${id}`, startedAt: '2026-08-15T08:00:00.000+03:00' }
    : null,
  assignedDriver: driverId
    ? { fullName: `Водій ${driverId}`, id: driverId }
    : null,
  createdAt: '2026-08-01T08:00:00.000+03:00',
  id,
  isActive: true,
  name: `Борт ${id}`,
  registrationNumber: `AA ${id}`,
  serviceClass: 'standard',
  status: active ? 'in_use' : 'available',
  updatedAt: '2026-08-15T08:00:00.000+03:00',
  version: 1,
});

test('logist driver projection keeps drivers only, removes duplicates and maps active board', () => {
  const first = driver('d-1', 'on_shift');
  const items = createLogistDriverResourceItems({
    users: [
      first,
      { ...first },
      driver('d-2', 'offline'),
      driver('dispatcher-1', 'online', { role: 'dispatcher' }),
    ],
    vehicles: [
      vehicle('4401', 'd-1'),
      vehicle('4402', 'd-2', false),
    ],
  });

  assert.deepEqual(items.map((item) => item.user.id), ['d-1', 'd-2']);
  assert.equal(items[0].vehicle?.id, '4401');
  assert.equal(items[1].vehicle, null);
});

test('logist driver summary and sections preserve on-shift then off-shift order', () => {
  const items = createLogistDriverResourceItems({
    users: [
      driver('d-1', 'on_shift'),
      driver('d-2', 'offline'),
      driver('d-3', 'inactive'),
      driver('d-4', 'password_change_required'),
    ],
    vehicles: [vehicle('4401', 'd-1')],
  });

  assert.deepEqual(getLogistDriversSummary(items), {
    offShift: 3,
    onShift: 1,
  });
  assert.deepEqual(
    getLogistDriverSections(items).map((section) => ({
      ids: section.items.map((item) => item.user.id),
      key: section.key,
    })),
    [
      { ids: ['d-1'], key: 'on_shift' },
      { ids: ['d-2', 'd-3', 'd-4'], key: 'off_shift' },
    ],
  );
});

test('inactive and password-change-required drivers stay off shift with original badges', () => {
  const items = createLogistDriverResourceItems({
    users: [
      driver('inactive', 'inactive'),
      driver('password', 'password_change_required'),
    ],
    vehicles: [],
  });
  const offShift = getLogistDriverSections(items)[1].items;

  assert.deepEqual(
    offShift.map((item) => item.user.status),
    ['inactive', 'password_change_required'],
  );
});

test('driver board matching keeps the first active assignment and returns empty sections safely', () => {
  const items = createLogistDriverResourceItems({
    users: [driver('d-1', 'offline')],
    vehicles: [vehicle('4401', 'd-1'), vehicle('4402', 'd-1')],
  });

  assert.equal(items.length, 1);
  assert.equal(items[0].vehicle?.id, '4401');
  assert.deepEqual(
    getLogistDriverSections([]).map((section) => section.items.length),
    [0, 0],
  );
});
