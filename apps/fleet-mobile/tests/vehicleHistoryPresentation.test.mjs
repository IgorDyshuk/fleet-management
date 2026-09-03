import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildVehicleHistoryEvents,
  getVehicleHistoryPreview,
  VEHICLE_HISTORY_PREVIEW_LIMIT,
} from '../src/features/admin/vehicleHistoryPresentation.ts';

test('vehicle history combines lifecycle, maintenance and shifts newest first', () => {
  const events = buildVehicleHistoryEvents({
    lifecycleHistory: [{
      createdAt: '2026-09-01T09:00:00.000Z',
      description: 'Борт повернуто в роботу',
      id: 'lifecycle-1',
      type: 'activated',
    }],
    maintenanceHistory: [{
      completedAt: '2026-09-01T11:00:00.000Z',
      description: 'Електрообладнання',
      id: 'maintenance-1',
      startedAt: '2026-09-01T10:00:00.000Z',
      status: 'completed',
    }],
    shiftHistory: [{
      driver: { fullName: 'Олег Петренко', id: 'driver-1' },
      endedAt: '2026-09-01T12:00:00.000Z',
      id: 'shift-1',
      startedAt: '2026-09-01T08:00:00.000Z',
      status: 'completed',
    }],
  });

  assert.deepEqual(events.map((event) => event.id), [
    'shift-end-shift-1',
    'maintenance-complete-maintenance-1',
    'maintenance-start-maintenance-1',
    'lifecycle-lifecycle-1',
    'shift-start-shift-1',
  ]);
  assert.equal(events[0].description, 'Зміну завершено: Олег Петренко');
  assert.equal(events[1].description, 'Ремонт завершено: Електрообладнання');
});

test('vehicle detail preview contains exactly ten newest history events', () => {
  const events = Array.from({ length: 13 }, (_, index) => ({
    description: `Подія ${index + 1}`,
    id: `event-${index + 1}`,
    occurredAt: `2026-09-${String(13 - index).padStart(2, '0')}T08:00:00.000Z`,
    timeLabel: `0${index + 1}:00`,
    tone: 'info',
  }));

  const preview = getVehicleHistoryPreview(events);

  assert.equal(VEHICLE_HISTORY_PREVIEW_LIMIT, 10);
  assert.equal(preview.length, 10);
  assert.deepEqual(preview.map((event) => event.id), [
    'event-1', 'event-2', 'event-3', 'event-4', 'event-5',
    'event-6', 'event-7', 'event-8', 'event-9', 'event-10',
  ]);
});
