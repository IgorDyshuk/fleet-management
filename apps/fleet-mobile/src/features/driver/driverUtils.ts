import {
  PROJECT_TIME_ZONE,
  type DriverShift,
  type DriverTrip,
  type DriverTripStatus,
  type Vehicle,
} from '@project-fleet/shared';

export const driverTripStatusLabel: Record<DriverTripStatus, string> = {
  pending_driver: 'Очікує рішення',
  assigned: 'Очікує виїзду',
  departed_to_pickup: 'Прямує на подачу',
  arrived_pickup: 'На місці подачі',
  departed_to_destination: 'Прямує до доставки',
  completed: 'Рейс завершено',
  rejected: 'Відхилено',
  reassignment: 'Повернено логісту',
  cancelled: 'Скасовано',
};

export const tripActionCopy: Partial<
  Record<DriverTripStatus, { label: string; confirmation: string }>
> = {
  assigned: {
    label: 'Виїхав на подачу',
    confirmation: 'Підтвердити виїзд до адреси подачі?',
  },
  departed_to_pickup: {
    label: 'Прибув на подачу',
    confirmation: 'Підтвердити прибуття на адресу подачі?',
  },
  arrived_pickup: {
    label: 'Виїхав до місця доставки',
    confirmation: 'Підтвердити виїзд до місця доставки?',
  },
  departed_to_destination: {
    label: 'Завершив рейс',
    confirmation: 'Підтвердити, що рейс повністю завершено?',
  },
};

const statusProgress: Partial<Record<DriverTripStatus, number>> = {
  assigned: 0,
  departed_to_pickup: 1,
  arrived_pickup: 2,
  departed_to_destination: 3,
  completed: 4,
};

export const getTripProgress = (status: DriverTripStatus) =>
  statusProgress[status] ?? 0;

export const getNavigationAddress = (trip: DriverTrip) =>
  trip.status === 'assigned' || trip.status === 'departed_to_pickup'
    ? trip.pickupAddress
    : trip.destinationAddress;

export const getNavigationLabel = (trip: DriverTrip) =>
  trip.status === 'assigned' || trip.status === 'departed_to_pickup'
    ? 'Відкрити подачу в навігаторі'
    : 'Відкрити доставку в навігаторі';

export const getDispatcherCommentLabel = (
  comment: string | null | undefined,
) => comment?.trim() || 'Не вказано';

export const formatShiftDuration = (startedAt: string, now = Date.now()) => {
  const totalMinutes = Math.max(
    0,
    Math.floor((now - new Date(startedAt).getTime()) / 60_000),
  );
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  return hours ? `${hours} год ${minutes} хв` : `${minutes} хв`;
};

export const getUrgentDecisionSecondsLeft = (
  deadlineAt: number,
  now = Date.now(),
) => Math.max(0, Math.ceil((deadlineAt - now) / 1_000));

export const formatTime = (value: string) =>
  new Date(value).toLocaleTimeString('uk-UA', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: PROJECT_TIME_ZONE,
  });

export const formatDateTime = (value: string) =>
  new Date(value).toLocaleString('uk-UA', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: PROJECT_TIME_ZONE,
  });

export type DriverShiftJournalTone = 'info' | 'success' | 'warning';

export interface DriverShiftJournalEntry {
  id: string;
  occurredAt: string;
  note: string | null;
  timeLabel: string;
  title: string;
  tone: DriverShiftJournalTone;
  vehicleLabel: string | null;
}

const getShiftVehicleLabel = (
  shift: DriverShift,
  vehicles: readonly Vehicle[],
) => {
  const vehicle = vehicles.find((candidate) => candidate.id === shift.vehicleId);
  if (!vehicle) {
    return null;
  }
  return `${vehicle.boardNumber} · ${vehicle.plateNumber}`;
};

const getShiftEndTitle = (shift: DriverShift) =>
  shift.endReason === 'driver_finished'
    ? 'Зміну завершено'
    : 'Зміну завершено достроково';

const getShiftEndNote = (shift: DriverShift) => {
  if (shift.endReason === 'breakdown') {
    return 'Причина: поломка автомобіля';
  }
  if (shift.endReason === 'logist_forced') {
    return 'Причина: завершено логістом';
  }
  return null;
};

export const buildDriverShiftJournal = (
  shifts: readonly DriverShift[],
  vehicles: readonly Vehicle[],
  driverId: string,
): DriverShiftJournalEntry[] =>
  shifts
    .filter((shift) => shift.driverId === driverId)
    .flatMap((shift) => {
      const vehicleLabel = getShiftVehicleLabel(shift, vehicles);
      const entries: (DriverShiftJournalEntry & { sortRank: number })[] = [
        {
          id: `${shift.id}-started`,
          note: null,
          occurredAt: shift.startedAt,
          sortRank: 0,
          timeLabel: formatDateTime(shift.startedAt),
          title: 'Зміну розпочато',
          tone: 'info',
          vehicleLabel,
        },
      ];

      if (shift.endedAt) {
        entries.push({
          id: `${shift.id}-ended`,
          note: getShiftEndNote(shift),
          occurredAt: shift.endedAt,
          sortRank: 1,
          timeLabel: formatDateTime(shift.endedAt),
          title: getShiftEndTitle(shift),
          tone: shift.endReason === 'driver_finished' ? 'success' : 'warning',
          vehicleLabel,
        });
      }

      return entries;
    })
    .sort((left, right) => {
      const timeDifference = right.occurredAt.localeCompare(left.occurredAt);
      if (timeDifference !== 0) {
        return timeDifference;
      }
      return right.sortRank - left.sortRank;
    })
    .map(({ sortRank: _sortRank, ...entry }) => entry);
