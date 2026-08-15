import type {
  OrderAssignmentStatus,
  OrderHistoryChange,
  OrderHistoryEntry,
  OrderHistoryField,
  OrderHistoryValue,
} from '@/services/orders/ordersModel';

import { formatAttentionReasonHistoryValue } from './orderHistoryAttentionPresentation.ts';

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

const fieldLabels: Partial<Record<OrderHistoryField, string>> = {
  attentionReason: 'Причина уваги',
  assignedVehicle: 'Борт',
  assignmentStatus: 'Статус призначення',
  clientPriceMinor: 'Ціна для клієнта',
  customerName: 'Ім’я замовника',
  customerPhone: 'Телефон',
  deceasedWeightKg: 'Вага покійного',
  destinationAddress: 'Адреса доставки',
  dispatcherComment: 'Коментар',
  operationType: 'Тип операції',
  pickupAddress: 'Адреса подачі',
  priority: 'Терміновість',
  serviceClass: 'Клас обслуговування',
  status: 'Статус замовлення',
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

const actorRoleTitles = {
  admin: 'Змінено адміністратором',
  dispatcher: 'Змінено диспетчером',
  driver: 'Змінено водієм',
  logist: 'Змінено логістом',
  system: 'Змінено системою',
} as const;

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

export const getOrderHistoryEventTitle = (entry: OrderHistoryEntry) => {
  if (entry.type === 'created') return 'Замовлення створено';
  if (entry.changes.some((change) => change.field === 'assignedVehicle')) {
    return 'Борт перепризначено';
  }
  if (
    entry.changes.length === 1 &&
    entry.changes[0]?.field === 'dispatcherComment' &&
    !entry.changes[0].before &&
    entry.changes[0].after
  ) {
    return 'Додано примітку';
  }
  if (entry.type === 'status_changed') return 'Статус замовлення змінено';
  return actorRoleTitles[entry.actor.role];
};

export const getOrderHistoryTone = (entry: OrderHistoryEntry) => {
  if (entry.type === 'created') return 'neutral' as const;
  if (
    entry.changes.some((change) => change.field === 'dispatcherComment') &&
    entry.changes.length === 1
  ) {
    return 'success' as const;
  }
  return entry.actor.role === 'logist' ? ('vip' as const) : ('info' as const);
};

const isSameDay = (left: string, right: string) => formatDate(left) === formatDate(right);

const formatValue = (field: OrderHistoryField, value: OrderHistoryValue) => {
  if (value == null || value === '') return 'Не вказано';
  if (field === 'clientPriceMinor') return formatMoney(Number(value));
  if (field === 'customerPhone') return formatPhone(String(value));
  if (field === 'deceasedWeightKg') return `${value} кг`;
  if (field === 'operationType') return operationLabels[value as keyof typeof operationLabels] ?? 'Не вказано';
  if (field === 'priority') return priorityLabels[value as keyof typeof priorityLabels] ?? 'Не вказано';
  if (field === 'serviceClass') return classLabels[value as keyof typeof classLabels] ?? 'Не вказано';
  if (field === 'status') return statusLabels[value as keyof typeof statusLabels] ?? 'Не вказано';
  if (field === 'assignmentStatus') {
    return assignmentStatusLabels[value as OrderAssignmentStatus] ?? 'Не вказано';
  }
  if (field === 'attentionReason') return formatAttentionReasonHistoryValue(value);
  return String(value);
};

export const presentOrderHistoryChange = (change: OrderHistoryChange) => {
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

  return {
    after: formatValue(change.field, change.after),
    before: formatValue(change.field, change.before),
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
