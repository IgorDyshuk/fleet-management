import type {
  VehicleLifecycleHistoryItem,
  VehicleMaintenanceHistoryItem,
  VehicleShiftHistoryItem,
} from './adminVehiclesModel';
import { formatStoredBreakdownDescription } from '../fleet/breakdownReasons.ts';

export const VEHICLE_HISTORY_PREVIEW_LIMIT = 10;

export type VehicleHistoryTone = 'danger' | 'info' | 'success' | 'warning';

export interface VehicleHistoryEvent {
  description: string;
  id: string;
  occurredAt: string;
  timeLabel: string;
  tone: VehicleHistoryTone;
}

export const getVehicleHistoryPreview = (
  events: readonly VehicleHistoryEvent[],
) => events.slice(0, VEHICLE_HISTORY_PREVIEW_LIMIT);

const getHistoryTimeLabel = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return `${String(date.getDate()).padStart(2, '0')}.${String(
    date.getMonth() + 1,
  ).padStart(2, '0')}, ${String(date.getHours()).padStart(2, '0')}:${String(
    date.getMinutes(),
  ).padStart(2, '0')}`;
};

const getShiftEndDescription = (item: VehicleShiftHistoryItem) => {
  if (item.status === 'active') {
    return `Зміна активна: ${item.driver.fullName}`;
  }

  if (item.status === 'force_ended') {
    return `Зміну примусово завершено: ${item.driver.fullName}`;
  }

  return `Зміну завершено: ${item.driver.fullName}`;
};

export const buildVehicleHistoryEvents = ({
  lifecycleHistory,
  maintenanceHistory,
  shiftHistory,
}: {
  lifecycleHistory: readonly VehicleLifecycleHistoryItem[];
  maintenanceHistory: readonly VehicleMaintenanceHistoryItem[];
  shiftHistory: readonly VehicleShiftHistoryItem[];
}): VehicleHistoryEvent[] => {
  const shiftEvents = shiftHistory.flatMap((item) => {
    const events: VehicleHistoryEvent[] = [
      {
        description: `Зміну розпочато: ${item.driver.fullName}`,
        id: `shift-start-${item.id}`,
        occurredAt: item.startedAt,
        timeLabel: getHistoryTimeLabel(item.startedAt),
        tone: 'info',
      },
    ];

    if (item.endedAt) {
      events.push({
        description: getShiftEndDescription(item),
        id: `shift-end-${item.id}`,
        occurredAt: item.endedAt,
        timeLabel: getHistoryTimeLabel(item.endedAt),
        tone: item.status === 'force_ended' ? 'warning' : 'success',
      });
    }

    return events;
  });

  const maintenanceEvents = maintenanceHistory.flatMap((item) => {
    const description = formatStoredBreakdownDescription(item.description);
    const events: VehicleHistoryEvent[] = [
      {
        description:
          item.status === 'open'
            ? `Борт переведено в ремонт: ${description}`
            : `Ремонт розпочато: ${description}`,
        id: `maintenance-start-${item.id}`,
        occurredAt: item.startedAt,
        timeLabel: getHistoryTimeLabel(item.startedAt),
        tone: 'danger',
      },
    ];

    if (item.completedAt) {
      events.push({
        description: `Ремонт завершено: ${description}`,
        id: `maintenance-complete-${item.id}`,
        occurredAt: item.completedAt,
        timeLabel: getHistoryTimeLabel(item.completedAt),
        tone: 'success',
      });
    }

    return events;
  });

  const lifecycleEvents = lifecycleHistory.map((item): VehicleHistoryEvent => ({
    description: item.description,
    id: `lifecycle-${item.id}`,
    occurredAt: item.createdAt,
    timeLabel: getHistoryTimeLabel(item.createdAt),
    tone: item.type === 'activated' ? 'success' : 'warning',
  }));

  return [...shiftEvents, ...maintenanceEvents, ...lifecycleEvents].sort(
    (left, right) => right.occurredAt.localeCompare(left.occurredAt),
  );
};
