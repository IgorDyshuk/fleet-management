import {
  getVehicleHistoryPresentation,
  getVisibleOrderHistoryChanges,
  type VehicleHistoryLabel,
} from './orderHistoryVisibilityModel.ts';
import { formatAttentionReasonHistoryValue } from './orderHistoryAttentionPresentation.ts';

import type {
  OrderAssignmentStatus,
  OrderHistoryChange,
  OrderHistoryEntry,
  OrderHistoryField,
  OrderHistoryValue,
  OrderTripStage,
} from '@/services/orders/ordersModel';

import {
  classLabels,
  formatDate,
  formatMoney,
  formatPhone,
  formatTime,
  operationLabels,
  priorityLabels,
  statusLabels,
} from './orderPresentation.ts';

export {
  buildVehicleHistoryLabels,
  formatVehicleHistoryValue,
  getVehicleHistoryIds,
  getVehicleHistoryPresentation,
  getOrderHistoryEventTitle,
  getVisibleOrderHistoryChanges,
  isSameHistoryValue,
  isVehicleHistoryField,
  type VehicleHistoryLabel,
  type VehicleHistoryLabelSource,
} from './orderHistoryVisibilityModel.ts';

const fieldLabels: Partial<Record<OrderHistoryField, string>> = {
  attentionReason: 'Причина уваги',
  assignedVehicle: 'Борт',
  assignmentStatus: 'Статус призначення',
  clientPriceMinor: 'Ціна для клієнта',
  companyRemainderMinor: 'Залишок компанії',
  customerName: 'Ім’я замовника',
  customerPhone: 'Телефон',
  deceasedWeightKg: 'Вага покійного',
  destinationAddress: 'Адреса доставки',
  dispatcherComment: 'Коментар',
  operationType: 'Тип операції',
  pickupAddress: 'Адреса подачі',
  plannedExecutorPaymentMinor: 'Планова виплата виконавцю',
  priority: 'Терміновість',
  resolvedAttentionCodes: 'Закриті причини уваги',
  serviceClass: 'Клас обслуговування',
  status: 'Статус замовлення',
  tripStage: 'Статус рейсу',
  vehicleId: 'Борт',
};

const tripStageLabels: Record<OrderTripStage, string> = {
  arrived_pickup: 'На місці подачі',
  assigned: 'Очікує виїзду',
  departed_to_destination: 'Прямує до доставки',
  departed_to_pickup: 'Прямує на подачу',
  completed: 'Рейс завершено',
  not_started: 'Не розпочато',
  pending_driver: 'Очікує рішення',
  reassignment: 'Потребує перепризначення',
  rejected: 'Відхилено',
};

const assignmentStatusLabels: Record<OrderAssignmentStatus, string> = {
  cancelled: 'Скасовано',
  completed: 'Завершено',
  confirmed: 'Підтверджено водієм',
  pending_driver: 'Очікує підтвердження',
  scheduled: 'Заплановано',
  superseded: 'Перепризначено',
  timed_out: 'Час очікування минув',
};

const isKnownField = (field: string): field is OrderHistoryField =>
  field in fieldLabels || field === 'scheduledAt';

export const sortOrderHistoryNewestFirst = (
  entries: readonly OrderHistoryEntry[],
) =>
  [...entries].sort(
    (left, right) =>
      Date.parse(right.occurredAt) - Date.parse(left.occurredAt) ||
      (right.versionAfter ?? 0) - (left.versionAfter ?? 0) ||
      right.id.localeCompare(left.id),
  );

export const getOrderHistoryTone = (entry: OrderHistoryEntry) => {
  if (entry.type === 'created') return 'neutral' as const;
  const visibleChanges = getVisibleOrderHistoryChanges(entry);
  if (
    visibleChanges.some((change) => change.field === 'dispatcherComment') &&
    visibleChanges.length === 1
  ) {
    return 'success' as const;
  }
  return entry.actor.role === 'logist' ? ('vip' as const) : ('info' as const);
};

const isSameDay = (left: string, right: string) => formatDate(left) === formatDate(right);

const formatValue = (
  field: OrderHistoryField,
  value: OrderHistoryValue,
  change?: OrderHistoryChange,
  side?: 'before' | 'after',
  vehicleLabels: Readonly<Record<string, VehicleHistoryLabel>> = {},
) => {
  // The server may not have persisted the initial `assigned` stage for older
  // trips. It is safe to infer it only for the first driver transition.
  if (
    field === 'tripStage' &&
    side === 'before' &&
    (value == null || value === '') &&
    change?.after === 'departed_to_pickup'
  ) {
    return tripStageLabels.assigned;
  }
  if (value == null || value === '') return 'Не вказано';
  if (change && side && (field === 'vehicleId' || field === 'assignedVehicle')) {
    return getVehicleHistoryPresentation(change, side, vehicleLabels).primary;
  }
  if (Array.isArray(value)) return value.length > 0 ? value.join(', ') : 'Не вказано';
  if (field === 'clientPriceMinor') return formatMoney(Number(value));
  if (field === 'companyRemainderMinor' || field === 'plannedExecutorPaymentMinor') {
    return formatMoney(Number(value));
  }
  if (field === 'customerPhone') return formatPhone(String(value));
  if (field === 'deceasedWeightKg') return `${value} кг`;
  if (field === 'operationType') return operationLabels[value as keyof typeof operationLabels] ?? 'Не вказано';
  if (field === 'priority') return priorityLabels[value as keyof typeof priorityLabels] ?? 'Не вказано';
  if (field === 'serviceClass') return classLabels[value as keyof typeof classLabels] ?? 'Не вказано';
  if (field === 'status') return statusLabels[value as keyof typeof statusLabels] ?? 'Не вказано';
  if (field === 'tripStage') return tripStageLabels[value as OrderTripStage] ?? 'Не вказано';
  if (field === 'assignmentStatus') {
    return assignmentStatusLabels[value as OrderAssignmentStatus] ?? 'Не вказано';
  }
  if (field === 'attentionReason') return formatAttentionReasonHistoryValue(value);
  return String(value);
};

export const presentOrderHistoryChange = (
  change: OrderHistoryChange,
  options: { vehicleLabels?: Readonly<Record<string, VehicleHistoryLabel>> } = {},
) => {
  if (!isKnownField(change.field)) return null;

  if (change.field === 'scheduledAt') {
    const before = typeof change.before === 'string' ? change.before : null;
    const after = typeof change.after === 'string' ? change.after : null;
    const timeOnly = before && after && isSameDay(before, after);
    return {
      after: after ? (timeOnly ? formatTime(after) : `${formatDate(after)} ${formatTime(after)}`) : 'Не вказано',
      before: before ? (timeOnly ? formatTime(before) : `${formatDate(before)} ${formatTime(before)}`) : 'Не вказано',
      label: timeOnly ? 'Час подачі' : 'Дата та час подачі',
    };
  }

  const vehiclePresentation = change.field === 'vehicleId' || change.field === 'assignedVehicle'
    ? {
      after: getVehicleHistoryPresentation(change, 'after', options.vehicleLabels),
      before: getVehicleHistoryPresentation(change, 'before', options.vehicleLabels),
    }
    : null;

  return {
    after: vehiclePresentation?.after.primary ?? formatValue(change.field, change.after, change, 'after', options.vehicleLabels),
    afterSecondary: vehiclePresentation?.after.secondary,
    before: vehiclePresentation?.before.primary ?? formatValue(change.field, change.before, change, 'before', options.vehicleLabels),
    beforeSecondary: vehiclePresentation?.before.secondary,
    label: fieldLabels[change.field] ?? null,
  };
};

export const getHistoryDateLabel = (occurredAt: string, now = new Date()) => {
  const today = new Intl.DateTimeFormat('uk-UA', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Europe/Kyiv',
  }).format(now);
  return formatDate(occurredAt) === today ? 'Сьогодні' : formatDate(occurredAt);
};
