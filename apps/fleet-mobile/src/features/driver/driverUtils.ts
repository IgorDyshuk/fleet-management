import {
  PROJECT_TIME_ZONE,
  type DriverTrip,
  type DriverTripStatus,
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
