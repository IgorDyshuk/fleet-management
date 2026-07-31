import type {
  OrderHistoryChange,
  OrderHistoryEntry,
  OrderHistoryField,
  OrderHistoryValue,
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

export type OrderHistoryFilter = 'all' | 'changes' | 'corrected' | 'created';

export const orderHistoryFilterOptions: readonly {
  label: string;
  value: OrderHistoryFilter;
}[] = [
  { label: 'Усі', value: 'all' },
  { label: 'Створення', value: 'created' },
  { label: 'Зміни', value: 'changes' },
  { label: 'Коригування', value: 'corrected' },
];

const fieldLabels: Partial<Record<OrderHistoryField, string>> = {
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

const actorRoleTitles = {
  dispatcher: 'Змінено диспетчером',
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
      right.versionAfter - left.versionAfter ||
      right.id.localeCompare(left.id),
  );

export const filterOrderHistory = (
  entries: readonly OrderHistoryEntry[],
  filter: OrderHistoryFilter,
) =>
  sortOrderHistoryNewestFirst(entries).filter((entry) => {
    if (filter === 'all') return true;
    if (filter === 'created') return entry.type === 'created';
    if (filter === 'corrected') return entry.type === 'corrected';
    return entry.type === 'updated' || entry.type === 'status_changed';
  });

export const getOrderHistoryEventTitle = (entry: OrderHistoryEntry) => {
  if (entry.type === 'created') return 'Замовлення створено';
  if (
    entry.changes.length === 1 &&
    entry.changes[0]?.field === 'dispatcherComment' &&
    !entry.changes[0].before &&
    entry.changes[0].after
  ) {
    return 'Додано примітку';
  }
  if (entry.type === 'corrected') return 'Внесено коригування';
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
  if (entry.type === 'corrected') return 'danger' as const;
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
