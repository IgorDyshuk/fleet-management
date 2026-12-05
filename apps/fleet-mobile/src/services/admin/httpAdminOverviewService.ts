import { ApiError, type ApiTransport } from '@project-fleet/api-client';

import type {
  AdminAttentionEvent,
  AdminMetricCardModel,
  AdminOverviewModel,
  AdminOverviewService,
  AdminRecentEvent,
  AdminRecentEventsPage,
  AdminRecentEventsPageOptions,
} from '../../features/admin/adminOverviewModel.ts';
import type { AdminRecentEventsJournal } from './adminRecentEventsJournal.ts';

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const invalidResponse = (reason: string) =>
  new ApiError({
    kind: 'invalid_response',
    code: 'ADMIN_OVERVIEW_RESPONSE_INVALID',
    message: 'Сервер повернув некоректні дані огляду.',
    details: { reason },
  });

const requiredString = (value: JsonRecord, key: string) => {
  const candidate = value[key];
  if (typeof candidate !== 'string' || candidate.length === 0) {
    throw invalidResponse(`${key} is missing or invalid.`);
  }
  return candidate;
};

const requiredNonNegativeInteger = (value: JsonRecord, key: string) => {
  const candidate = value[key];
  if (
    typeof candidate !== 'number' ||
    !Number.isInteger(candidate) ||
    candidate < 0
  ) {
    throw invalidResponse(`${key} is missing or invalid.`);
  }
  return candidate;
};

const formatTime = (value: string, options: Intl.DateTimeFormatOptions) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw invalidResponse('event.occurredAt is invalid.');
  }
  return date.toLocaleString('uk-UA', options);
};

const formatEventTime = (value: string) =>
  formatTime(value, { hour: '2-digit', minute: '2-digit' });

const formatElapsed = (value: string) => {
  const occurredAt = new Date(value);
  if (Number.isNaN(occurredAt.getTime())) {
    throw invalidResponse('attentionEvent.occurredAt is invalid.');
  }

  const elapsedMinutes = Math.max(
    0,
    Math.floor((Date.now() - occurredAt.getTime()) / 60_000),
  );
  if (elapsedMinutes < 1) {
    return 'щойно';
  }
  if (elapsedMinutes < 60) {
    return `${elapsedMinutes} хв`;
  }
  if (elapsedMinutes < 24 * 60) {
    return `${Math.floor(elapsedMinutes / 60)} год`;
  }
  return formatTime(value, { day: '2-digit', month: '2-digit' });
};

const isValidIsoDate = (value: string) => {
  const date = new Date(value);
  return !Number.isNaN(date.getTime());
};

type RecentEventPresentation = Pick<
  AdminRecentEvent,
  'accent' | 'fallback' | 'icon'
> & {
  defaultDescription: string;
  defaultTitle: string;
};

const normalizeEventType = (type: string) =>
  type.trim().toLowerCase().replaceAll('_', '.');

const eventTypeHasEveryPart = (type: string, parts: readonly string[]) =>
  parts.every((part) => type.includes(part));

const isCancelledOrderStatus = (value: string | null | undefined) => {
  const normalized = value?.trim().toLowerCase();
  return normalized === 'cancelled' || normalized === 'canceled' || normalized === 'скасовано';
};

const hasOrderCancellationText = (value: unknown) =>
  typeof value === 'string' && /cancel|скасован|скасув/iu.test(value);

const isOrderCancellationEvent = (
  input: JsonRecord,
  type: string,
  records: readonly JsonRecord[],
) =>
  eventTypeHasEveryPart(type, ['cancel']) ||
  isCancelledOrderStatus(getChangedValue(records, 'status', 'after')) ||
  hasOrderCancellationText(input.title) ||
  hasOrderCancellationText(input.description);

const isAssignedOrderStatus = (value: string | null | undefined) =>
  value?.trim().toLowerCase() === 'assigned';

const hasOrderAssignmentText = (value: unknown) =>
  typeof value === 'string' && /assign|признач/iu.test(value);

const isOrderReassignmentEvent = (input: JsonRecord, type: string) =>
  eventTypeHasEveryPart(type, ['reassign']) ||
  (typeof input.title === 'string' && /reassign|перепризнач/iu.test(input.title)) ||
  (typeof input.description === 'string' && /reassign|перепризнач/iu.test(input.description));

const isOrderAssignmentEvent = (
  input: JsonRecord,
  type: string,
  records: readonly JsonRecord[],
) => {
  if (
    isOrderCancellationEvent(input, type, records) ||
    isOrderReassignmentEvent(input, type)
  ) {
    return false;
  }
  const hasAssignmentSnapshot = records.some((record) =>
    getRecords(record, ['assignment', 'activeAssignment']).length > 0);
  return (
    eventTypeHasEveryPart(type, ['assign']) ||
    isAssignedOrderStatus(getChangedValue(records, 'status', 'after')) ||
    hasOrderAssignmentText(input.title) ||
    hasOrderAssignmentText(input.description) ||
    (hasAssignmentSnapshot && getVehicleOverviewLabel(records) !== null)
  );
};

const isRawEventText = (value: string, type: string) => {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return true;
  }
  const normalizedValue = normalizeEventType(trimmed);
  const normalizedType = normalizeEventType(type);
  return (
    normalizedValue === normalizedType ||
    /^[a-z]+(?:[._-][a-z0-9]+)+$/i.test(trimmed)
  );
};

const isGenericEventText = (value: string) => {
  const trimmed = value.trim();
  return (
    trimmed === 'Подія автопарку' ||
    trimmed === 'Подія користувача' ||
    trimmed === 'Подія замовлення' ||
    trimmed === 'Зміна користувача' ||
    trimmed === 'Дані замовлення оновлено' ||
    trimmed === 'Дані користувача оновлено' ||
    trimmed === 'Користувача додано до системи' ||
    trimmed === 'Тимчасовий пароль видано' ||
    trimmed === 'Дані борта оновлено' ||
    trimmed === 'Автомобіль переведено у ремонт' ||
    trimmed === 'Оновлено стан автомобіля'
  );
};

const incompleteBusinessDescriptions = new Set([
  'Борт додано до автопарку',
  'Борт переведено в ремонт',
  'Борт повернуто до активного автопарку',
  'Водія закріплено за бортом',
  'Водія знято з борта',
  'Дані борта оновлено',
  'Замовлення додано до системи',
  'Замовлення завершено',
  'Замовлення призначено',
  'Користувача активовано',
  'Користувача деактивовано',
  'Користувача додано до системи',
  'Оновлено дані борта',
  'Оновлено дані користувача',
  'Оновлено зміну',
  'Оновлено стан замовлення',
  'Перший вхід завершено',
  'Ремонт завершено',
  'Тимчасовий пароль видано',
]);

const isIncompleteBusinessDescription = (value: string) =>
  incompleteBusinessDescriptions.has(value.trim());

const normalizeMeaningfulBusinessDescription = (
  type: string,
  description: string,
) => {
  const normalizedEvent = normalizeEventType(type);
  const trimmed = description.trim();

  if (
    (normalizedEvent.includes('user') || normalizedEvent.includes('worker')) &&
    (normalizedEvent.includes('create') || normalizedEvent.includes('created'))
  ) {
    const createdUserMatch = trimmed.match(/^Додано\s+(.+?)\s+\(([^)]+)\)$/u);
    if (createdUserMatch) {
      return `${createdUserMatch[1]} · ${createdUserMatch[2]}`;
    }
  }

  if (
    normalizedEvent.includes('breakdown') ||
    eventTypeHasEveryPart(normalizedEvent, ['maintenance', 'start'])
  ) {
    const registrationNumber = trimmed.match(
      /[A-ZА-ЯІЇЄ]{2}\s+\d{4}\s+[A-ZА-ЯІЇЄ]{2}/u,
    )?.[0];
    const reason = readOptionalString(trimmed.split(':').at(-1));
    if (registrationNumber && reason && reason !== trimmed) {
      return compactParts([registrationNumber, reason]);
    }
  }

  return trimmed;
};

const compactParts = (parts: readonly (string | null | undefined)[]) =>
  parts
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(' · ');

const compactChangedText = (value: string | null) =>
  value ? `Змінено ${value}` : null;

const readOptionalString = (input: unknown) =>
  typeof input === 'string' && input.trim().length > 0 ? input.trim() : null;

const getRecord = (input: JsonRecord, key: string) =>
  isRecord(input[key]) ? input[key] : null;

const getRecords = (
  input: JsonRecord,
  keys: readonly string[],
): JsonRecord[] =>
  keys.flatMap((key) => {
    const value = input[key];
    if (isRecord(value)) {
      return [value];
    }
    return [];
  });

const getStringFromRecords = (
  records: readonly JsonRecord[],
  keys: readonly string[],
) => {
  for (const record of records) {
    for (const key of keys) {
      const value = readOptionalString(record[key]);
      if (value) {
        return value;
      }
    }
  }
  return null;
};

const getFirstArrayOfStrings = (
  records: readonly JsonRecord[],
  keys: readonly string[],
) => {
  for (const record of records) {
    for (const key of keys) {
      const value = record[key];
      if (Array.isArray(value)) {
        const strings = value
          .map(readOptionalString)
          .filter((item): item is string => Boolean(item));
        if (strings.length > 0) {
          return strings;
        }
      }
    }
  }
  return [];
};

const roleLabels: Record<string, string> = {
  admin: 'Адміністратор',
  dispatcher: 'Диспетчер',
  driver: 'Водій',
  logist: 'Логіст',
};

const serviceClassLabels: Record<string, string> = {
  standard: 'Стандартний',
  vip: 'VIP',
};

const breakdownReasonLabels: Record<string, string> = {
  accident: 'ДТП',
  electrical: 'Електрообладнання',
  engine: 'Двигун',
  other: 'Інша причина',
  tire: 'Колесо',
  wheel: 'Колесо',
};

const userFieldLabels: Record<string, string> = {
  email: 'email',
  firstName: 'ім’я',
  fullName: 'ім’я',
  isActive: 'статус',
  lastName: 'прізвище',
  phone: 'номер телефону',
  role: 'роль',
};

const vehicleFieldLabels: Record<string, string> = {
  name: 'назву',
  registrationNumber: 'державний номер',
  serviceClass: 'клас борта',
  status: 'технічний стан',
};

const sensitiveFieldPattern = /password|token|secret|hash|credential/i;

const toHumanRole = (value: string | null) =>
  value ? roleLabels[value] ?? value : null;

const toHumanServiceClass = (value: string | null) =>
  value ? serviceClassLabels[value] ?? value : null;

const toHumanBreakdownReason = (value: string | null) =>
  value ? breakdownReasonLabels[value] ?? value : null;

const joinLabels = (labels: readonly string[]) => {
  if (labels.length === 0) {
    return null;
  }
  if (labels.length === 1) {
    return labels[0];
  }
  if (labels.length === 2) {
    return `${labels[0]} та ${labels[1]}`;
  }
  return `${labels.slice(0, -1).join(', ')} та ${labels[labels.length - 1]}`;
};

const getEventRecords = (event: JsonRecord) => {
  const details = getRecord(event, 'details');
  const metadata = getRecord(event, 'metadata');
  const payload = getRecord(event, 'payload');
  const data = getRecord(event, 'data');
  return [event, details, metadata, payload, data].filter(
    (record): record is JsonRecord => Boolean(record),
  );
};

const getBeforeAfterRecords = (records: readonly JsonRecord[]) => {
  return {
    after: records.flatMap((record) =>
      getRecords(record, ['after', 'new', 'next', 'newValues']),
    ),
    before: records.flatMap((record) =>
      getRecords(record, ['before', 'old', 'previous', 'oldValues']),
    ),
  };
};

const getChangedFieldKeys = (records: readonly JsonRecord[]) => {
  const fromArray = getFirstArrayOfStrings(records, [
    'changedFields',
    'changed',
    'fields',
  ]);
  if (fromArray.length > 0) {
    return fromArray.filter((field) => !sensitiveFieldPattern.test(field));
  }

  const { after, before } = getBeforeAfterRecords(records);
  const keys = new Set<string>();
  for (const record of [...before, ...after]) {
    for (const key of Object.keys(record)) {
      if (!sensitiveFieldPattern.test(key)) {
        keys.add(key);
      }
    }
  }
  return [...keys];
};

const getChangedValue = (
  records: readonly JsonRecord[],
  key: string,
  side: 'after' | 'before',
) => {
  const sourceRecords =
    side === 'before'
      ? getBeforeAfterRecords(records).before
      : getBeforeAfterRecords(records).after;
  return getStringFromRecords(sourceRecords, [key]);
};

const formatChangedFields = (
  records: readonly JsonRecord[],
  fieldLabels: Record<string, string>,
) => {
  const changedFields = getChangedFieldKeys(records).filter(
    (field) => field in fieldLabels,
  );
  const labels = changedFields.map((field) => fieldLabels[field]);
  return joinLabels([...new Set(labels)]);
};

const getTargetUserName = (records: readonly JsonRecord[]) => {
  const userRecords = records.flatMap((record) =>
    getRecords(record, ['targetUser', 'user', 'worker', 'driver', 'target']),
  );
  return (
    getStringFromRecords(userRecords, [
      'fullName',
      'displayName',
      'name',
      'targetName',
      'userName',
      'workerName',
      'driverName',
    ]) ??
    getStringFromRecords(records, [
      'targetUserName',
      'userName',
      'workerName',
      'driverName',
      'fullName',
      'displayName',
      'targetName',
    ])
  );
};

const getTargetUserRole = (records: readonly JsonRecord[]) => {
  const userRecords = records.flatMap((record) =>
    getRecords(record, ['targetUser', 'user', 'worker', 'driver', 'target']),
  );
  return toHumanRole(getStringFromRecords([...userRecords, ...records], ['role']));
};

const getVehicleIdentity = (records: readonly JsonRecord[]) => {
  const vehicleRecords = records.flatMap((record) =>
    getRecords(record, ['targetVehicle', 'vehicle', 'target']),
  );
  const name =
    getStringFromRecords(vehicleRecords, ['name', 'vehicleName', 'displayName']) ??
    getStringFromRecords(records, ['vehicleName', 'targetVehicleName']);
  const registrationNumber =
    getStringFromRecords(vehicleRecords, ['registrationNumber', 'plateNumber']) ??
    getStringFromRecords(records, [
      'registrationNumber',
      'vehicleRegistrationNumber',
      'plateNumber',
    ]);
  return compactParts([name, registrationNumber]);
};

/**
 * Assignment events are immutable history. Prefer their nested vehicle
 * snapshot over the current order vehicle, which may already have changed.
 */
const getAssignmentVehicleIdentity = (
  records: readonly JsonRecord[],
  assignmentKey: 'assignment' | 'previousAssignment',
) => {
  const assignmentRecords = records.flatMap((record) =>
    getRecords(record, [assignmentKey]),
  );
  const vehicleRecords = assignmentRecords.flatMap((assignment) =>
    getRecords(assignment, ['vehicle']),
  );
  const name = getStringFromRecords(vehicleRecords, [
    'name',
    'vehicleName',
    'displayName',
  ]);
  const registrationNumber = getStringFromRecords(vehicleRecords, [
    'registrationNumber',
    'plateNumber',
  ]);
  const identity = compactParts([name, registrationNumber]);
  return identity || null;
};

const getVehicleOverviewLabel = (records: readonly JsonRecord[]) => {
  const vehicleRecords = records.flatMap((record) =>
    getRecords(record, ['targetVehicle', 'vehicle', 'target']),
  );
  const registrationNumber =
    getStringFromRecords(vehicleRecords, ['registrationNumber', 'plateNumber']) ??
    getStringFromRecords(records, [
      'registrationNumber',
      'vehicleRegistrationNumber',
      'plateNumber',
    ]);
  const name =
    getStringFromRecords(vehicleRecords, ['name', 'vehicleName', 'displayName']) ??
    getStringFromRecords(records, ['vehicleName', 'targetVehicleName']);
  return registrationNumber ?? name;
};

const getActorName = (records: readonly JsonRecord[]) => {
  const actorRecords = records.flatMap((record) =>
    getRecords(record, [
      'actor',
      'createdBy',
      'reportedBy',
      'reportedByDriver',
      'updatedBy',
    ]),
  );

  return (
    getStringFromRecords(actorRecords, ['fullName', 'displayName', 'name']) ??
    getStringFromRecords(records, ['actorName', 'createdByName', 'reportedByName'])
  );
};

const getActorRole = (records: readonly JsonRecord[]) => {
  const actorRecords = records.flatMap((record) =>
    getRecords(record, [
      'actor',
      'createdBy',
      'reportedBy',
      'reportedByDriver',
      'updatedBy',
    ]),
  );
  const explicitRole = toHumanRole(
    getStringFromRecords([...actorRecords, ...records], [
      'role',
      'actorRole',
      'createdByRole',
      'reportedByRole',
      'updatedByRole',
    ]),
  );
  if (explicitRole) {
    return explicitRole;
  }

  const reportedByDriverRecords = records.flatMap((record) =>
    getRecords(record, ['reportedByDriver']),
  );
  return reportedByDriverRecords.length > 0 ? roleLabels.driver : null;
};

const getActorDescription = (records: readonly JsonRecord[]) => {
  const actorName = getActorName(records);
  const actorRole = getActorRole(records);
  if (actorName && actorRole) {
    return `${actorRole}: ${actorName}`;
  }
  return actorName ?? null;
};

const formatOrderNumber = (value: string | null) => {
  if (!value) {
    return null;
  }
  return value.trim().startsWith('№') ? value.trim() : `№${value.trim()}`;
};

const getAttentionVehicleSnapshot = (records: readonly JsonRecord[]) => {
  const vehicleRecords = records.flatMap((record) =>
    getRecords(record, ['targetVehicle', 'vehicle', 'target']),
  );
  const name =
    getStringFromRecords(vehicleRecords, ['name', 'vehicleName', 'displayName']) ??
    getStringFromRecords(records, ['vehicleName', 'targetVehicleName']);
  const registrationNumber =
    getStringFromRecords(vehicleRecords, ['registrationNumber', 'plateNumber']) ??
    getStringFromRecords(records, [
      'registrationNumber',
      'vehicleRegistrationNumber',
      'plateNumber',
    ]);

  return name || registrationNumber
    ? {
        ...(name ? { name } : {}),
        ...(registrationNumber ? { registrationNumber } : {}),
      }
    : undefined;
};

const getAttentionDriverSnapshot = (records: readonly JsonRecord[]) => {
  const driverRecords = records.flatMap((record) =>
    getRecords(record, [
      'assignedDriver',
      'driver',
      'reportedByDriver',
      'currentDriver',
    ]),
  );
  const fullName =
    getStringFromRecords(driverRecords, ['fullName', 'displayName', 'name']) ??
    getStringFromRecords(records, ['driverName', 'assignedDriverName']);
  const phone =
    getStringFromRecords(driverRecords, ['phone', 'phoneNumber']) ??
    getStringFromRecords(records, ['driverPhone', 'assignedDriverPhone']);

  return fullName
    ? {
        fullName,
        ...(phone ? { phone } : {}),
      }
    : undefined;
};

const getAttentionActorName = (records: readonly JsonRecord[]) => {
  const actorRecords = records.flatMap((record) =>
    getRecords(record, [
      'actor',
      'createdBy',
      'reportedBy',
      'reportedByDriver',
      'updatedBy',
    ]),
  );

  return (
    getStringFromRecords(actorRecords, ['fullName', 'displayName', 'name']) ??
    getStringFromRecords(records, ['actorName', 'createdByName', 'reportedByName'])
  );
};

const getAttentionActorRole = (records: readonly JsonRecord[]) => {
  const actorRecords = records.flatMap((record) =>
    getRecords(record, [
      'actor',
      'createdBy',
      'reportedBy',
      'reportedByDriver',
      'updatedBy',
    ]),
  );
  const explicitRole = toHumanRole(
    getStringFromRecords([...actorRecords, ...records], [
      'role',
      'actorRole',
      'createdByRole',
      'reportedByRole',
      'updatedByRole',
    ]),
  );
  if (explicitRole) {
    return explicitRole;
  }

  const reportedByDriverRecords = records.flatMap((record) =>
    getRecords(record, ['reportedByDriver']),
  );
  if (reportedByDriverRecords.length > 0) {
    return roleLabels.driver;
  }

  return undefined;
};

const getAttentionUpdatedAt = (records: readonly JsonRecord[]) => {
  const updatedAt = getStringFromRecords(records, [
    'updatedAt',
    'lastUpdatedAt',
    'resolvedAt',
  ]);
  if (!updatedAt) {
    return undefined;
  }
  if (!isValidIsoDate(updatedAt)) {
    throw invalidResponse('attention event updatedAt is invalid.');
  }
  return updatedAt;
};

const getAttentionProblem = (records: readonly JsonRecord[]) =>
  toHumanBreakdownReason(
    getStringFromRecords(records, [
      'reasonCode',
      'reason',
      'breakdownReason',
      'maintenanceReason',
    ]),
  ) ??
  getStringFromRecords(records, [
    'reasonLabel',
    'problem',
    'problemDescription',
    'maintenanceDescription',
  ]);

const getAttentionComment = (records: readonly JsonRecord[]) =>
  getStringFromRecords(records, [
    'comment',
    'repairComment',
    'maintenanceComment',
    'note',
    'notes',
  ]);

const getVehicleServiceClass = (records: readonly JsonRecord[]) => {
  const vehicleRecords = records.flatMap((record) =>
    getRecords(record, ['targetVehicle', 'vehicle', 'target']),
  );
  return toHumanServiceClass(
    getStringFromRecords([...vehicleRecords, ...records], ['serviceClass']),
  );
};

const getBreakdownReason = (records: readonly JsonRecord[]) =>
  toHumanBreakdownReason(
    getStringFromRecords(records, [
      'reasonLabel',
      'reason',
      'reasonCode',
      'maintenanceReason',
      'breakdownReason',
      'comment',
    ]),
  );

const formatUserEvent = (type: string, records: readonly JsonRecord[]) => {
  const userName = getTargetUserName(records);
  const userRole = getTargetUserRole(records);
  const beforeRole = toHumanRole(getChangedValue(records, 'role', 'before'));
  const afterRole = toHumanRole(getChangedValue(records, 'role', 'after'));
  const isRoleChange =
    eventTypeHasEveryPart(type, ['role']) || beforeRole !== null || afterRole !== null;

  if (eventTypeHasEveryPart(type, ['created']) || eventTypeHasEveryPart(type, ['create'])) {
    return {
      description: compactParts([userName, userRole]) || 'Користувача додано до системи',
      title: 'Користувача створено',
    };
  }

  if (isRoleChange) {
    return {
      description:
        compactParts([
          userName,
          beforeRole && afterRole ? `${beforeRole} → ${afterRole}` : 'Змінено роль',
        ]) || 'Змінено роль користувача',
      title: 'Змінено роль користувача',
    };
  }

  if (eventTypeHasEveryPart(type, ['deactivated']) || eventTypeHasEveryPart(type, ['deactivate'])) {
    return {
      description: compactParts([userName, userRole]) || 'Користувача деактивовано',
      title: 'Користувача деактивовано',
    };
  }

  if (eventTypeHasEveryPart(type, ['activated']) || eventTypeHasEveryPart(type, ['activate'])) {
    return {
      description: compactParts([userName, userRole]) || 'Користувача активовано',
      title: 'Користувача активовано',
    };
  }

  if (eventTypeHasEveryPart(type, ['password', 'reset'])) {
    return {
      description:
        compactParts([userName, 'Тимчасовий пароль видано']) ||
        'Тимчасовий пароль видано',
      title: 'Пароль скинуто',
    };
  }

  if (
    eventTypeHasEveryPart(type, ['password', 'change']) ||
    eventTypeHasEveryPart(type, ['first', 'login']) ||
    eventTypeHasEveryPart(type, ['complete', 'first', 'login'])
  ) {
    return {
      description:
        compactParts([userName, 'Перший вхід завершено']) ||
        'Перший вхід завершено',
      title: 'Пароль змінено',
    };
  }

  const changed = formatChangedFields(records, userFieldLabels);
  return {
    description:
      compactParts([userName, compactChangedText(changed)]) ||
      'Оновлено дані користувача',
    title: 'Оновлено дані користувача',
  };
};

const formatVehicleEvent = (type: string, records: readonly JsonRecord[]) => {
  const vehicle = getVehicleOverviewLabel(records) ?? getVehicleIdentity(records);
  const serviceClass = getVehicleServiceClass(records);
  const beforeServiceClass = toHumanServiceClass(
    getChangedValue(records, 'serviceClass', 'before'),
  );
  const afterServiceClass = toHumanServiceClass(
    getChangedValue(records, 'serviceClass', 'after'),
  );
  const reason = getBreakdownReason(records);
  const driverName = getTargetUserName(records);
  const actorDescription = getActorDescription(records);

  if (eventTypeHasEveryPart(type, ['breakdown']) || eventTypeHasEveryPart(type, ['maintenance', 'start'])) {
    return {
      description:
        compactParts([vehicle, reason, actorDescription]) ||
        'Борт переведено в ремонт',
      title: 'Борт переведено в ремонт',
    };
  }

  if (eventTypeHasEveryPart(type, ['maintenance', 'complete']) || eventTypeHasEveryPart(type, ['restore'])) {
    return {
      description: compactParts([vehicle, 'Ремонт завершено']) || 'Ремонт завершено',
      title: 'Борт повернуто в роботу',
    };
  }

  if (eventTypeHasEveryPart(type, ['created']) || eventTypeHasEveryPart(type, ['create'])) {
    return {
      description: compactParts([vehicle, serviceClass]) || 'Борт додано до автопарку',
      title: 'Борт створено',
    };
  }

  if (eventTypeHasEveryPart(type, ['driver', 'unassigned']) || eventTypeHasEveryPart(type, ['unassign', 'driver'])) {
    return {
      description: compactParts([driverName, vehicle]) || 'Водія знято з борта',
      title: 'Водія знято з борта',
    };
  }

  if (eventTypeHasEveryPart(type, ['driver', 'assigned']) || eventTypeHasEveryPart(type, ['assign', 'driver'])) {
    return {
      description: compactParts([driverName, vehicle]) || 'Водія закріплено за бортом',
      title: 'Водія закріплено за бортом',
    };
  }

  if (eventTypeHasEveryPart(type, ['deactivated']) || eventTypeHasEveryPart(type, ['deactivate'])) {
    return {
      description: vehicle || 'Борт тимчасово недоступний для роботи',
      title: 'Борт виведено з роботи',
    };
  }

  if (eventTypeHasEveryPart(type, ['activated']) || eventTypeHasEveryPart(type, ['activate'])) {
    return {
      description: vehicle || 'Борт повернуто до активного автопарку',
      title: 'Борт повернуто в роботу',
    };
  }

  const changed = beforeServiceClass && afterServiceClass
    ? `${beforeServiceClass} → ${afterServiceClass}`
    : formatChangedFields(records, vehicleFieldLabels);
  return {
    description:
      compactParts([vehicle, compactChangedText(changed)]) ||
      'Оновлено дані борта',
    title: 'Борт оновлено',
  };
};

const formatShiftEvent = (type: string, records: readonly JsonRecord[]) => {
  const driverName = getTargetUserName(records);
  const vehicle = getVehicleOverviewLabel(records) ?? getVehicleIdentity(records);
  const reason =
    toHumanBreakdownReason(getStringFromRecords(records, ['endReason', 'reason'])) ??
    getStringFromRecords(records, ['reasonLabel']);
  const normalizedReason = reason === 'breakdown' ? 'Поломка' : reason;
  const description =
    compactParts([driverName, vehicle, normalizedReason]) || 'Оновлено зміну';

  if (
    eventTypeHasEveryPart(type, ['force', 'end']) ||
    eventTypeHasEveryPart(type, ['breakdown'])
  ) {
    return { description, title: 'Зміну завершено достроково' };
  }
  if (eventTypeHasEveryPart(type, ['start']) || eventTypeHasEveryPart(type, ['created'])) {
    return { description, title: 'Зміну розпочато' };
  }
  if (eventTypeHasEveryPart(type, ['end']) || eventTypeHasEveryPart(type, ['completed'])) {
    return { description, title: 'Зміну завершено' };
  }
  return { description, title: 'Оновлено зміну' };
};

const formatOrderEvent = (
  input: JsonRecord,
  type: string,
  records: readonly JsonRecord[],
) => {
  const orderRecords = records.flatMap((record) =>
    getRecords(record, ['targetOrder', 'order', 'target']),
  );
  const orderNumber =
    getStringFromRecords(orderRecords, ['publicNumber', 'number', 'orderNumber']) ??
    getStringFromRecords(records, ['publicNumber', 'orderNumber']);
  const orderAddress =
    getStringFromRecords(orderRecords, [
      'address',
      'pickupAddress',
      'deliveryAddress',
      'displayAddress',
    ]) ?? getStringFromRecords(records, ['address', 'pickupAddress', 'deliveryAddress']);
  const vehicle = getVehicleOverviewLabel(records);
  const vehicleIdentity = getVehicleIdentity(records);
  const previousAssignmentVehicle = getAssignmentVehicleIdentity(
    records,
    'previousAssignment',
  );
  const assignedVehicle =
    getAssignmentVehicleIdentity(records, 'assignment') ?? vehicleIdentity;
  const driverName = getTargetUserName(records);
  const actorDescription = getActorDescription(records);
  const beforeStatus = getChangedValue(records, 'status', 'before');
  const afterStatus = getChangedValue(records, 'status', 'after');
  const statusChange = beforeStatus && afterStatus ? `${beforeStatus} → ${afterStatus}` : null;
  const isCancellation = isOrderCancellationEvent(input, type, records);
  const isReassignment = isOrderReassignmentEvent(input, type);
  const isAssignment = isOrderAssignmentEvent(input, type, records);

  if (eventTypeHasEveryPart(type, ['created']) || eventTypeHasEveryPart(type, ['create'])) {
    return {
      description:
        compactParts([formatOrderNumber(orderNumber), actorDescription, orderAddress]) ||
        'Замовлення додано до системи',
      title: 'Створено замовлення',
    };
  }

  if (isCancellation) {
    return {
      description:
        compactParts([
          formatOrderNumber(orderNumber),
          actorDescription,
          statusChange ?? 'Скасовано',
        ]) || 'Скасовано',
      title: 'Замовлення скасовано',
    };
  }

  if (isReassignment) {
    const reassignedVehicle = previousAssignmentVehicle && assignedVehicle
      ? `${previousAssignmentVehicle} → ${assignedVehicle}`
      : assignedVehicle ?? previousAssignmentVehicle;
    return {
      description:
        compactParts([
          formatOrderNumber(orderNumber),
          actorDescription,
          driverName ? `Водій: ${driverName}` : null,
          reassignedVehicle ? `Борт: ${reassignedVehicle}` : null,
        ]) || 'Борт перепризначено',
      title: 'Перепризначив борт',
    };
  }

  if (isAssignment) {
    return {
      description:
        compactParts([
          formatOrderNumber(orderNumber),
          actorDescription,
          driverName ? `Водій: ${driverName}` : null,
          assignedVehicle ? `Борт: ${assignedVehicle}` : null,
        ]) || 'Борт призначено на замовлення',
      title: 'Призначив борт на замовлення',
    };
  }

  if (
    eventTypeHasEveryPart(type, ['complete']) ||
    eventTypeHasEveryPart(type, ['completed']) ||
    eventTypeHasEveryPart(type, ['finish'])
  ) {
    return {
      description:
        compactParts([
          formatOrderNumber(orderNumber),
          actorDescription,
          statusChange ?? 'Завершено',
          vehicle,
        ]) || 'Завершено',
      title: 'Статус замовлення змінено',
    };
  }

  return {
    description:
      compactParts([formatOrderNumber(orderNumber), actorDescription, statusChange]) ||
      'Дані замовлення оновлено',
    title: statusChange ? 'Статус замовлення змінено' : 'Дані замовлення оновлено',
  };
};

const formatRecentEventCopy = (
  input: JsonRecord,
  type: string,
  presentation: RecentEventPresentation,
) => {
  const normalizedEvent = normalizeEventType(type);
  const records = getEventRecords(input);

  if (
    normalizedEvent.includes('password') ||
    eventTypeHasEveryPart(normalizedEvent, ['first', 'login'])
  ) {
    return formatUserEvent(normalizedEvent, records);
  }
  if (normalizedEvent.includes('shift')) {
    return formatShiftEvent(normalizedEvent, records);
  }
  if (
    normalizedEvent.includes('vehicle') ||
    normalizedEvent.includes('breakdown') ||
    normalizedEvent.includes('maintenance') ||
    normalizedEvent.includes('sanitation')
  ) {
    return formatVehicleEvent(normalizedEvent, records);
  }
  if (normalizedEvent.includes('user') || normalizedEvent.includes('worker')) {
    return formatUserEvent(normalizedEvent, records);
  }
  if (normalizedEvent.includes('order')) {
    return formatOrderEvent(input, normalizedEvent, records);
  }

  return {
    description: presentation.defaultDescription,
    title: presentation.defaultTitle,
  };
};

const isPasswordOrFirstLoginEvent = (normalizedEvent: string) =>
  normalizedEvent.includes('password') ||
  eventTypeHasEveryPart(normalizedEvent, ['first', 'login']);

const isIgnorableRecentEventType = (normalizedEvent: string) => {
  if (isPasswordOrFirstLoginEvent(normalizedEvent)) {
    return false;
  }

  if (
    normalizedEvent.includes('heartbeat') ||
    normalizedEvent.includes('refresh') ||
    normalizedEvent.includes('activity') ||
    normalizedEvent.includes('session') ||
    normalizedEvent.includes('access') ||
    normalizedEvent.includes('token')
  ) {
    return true;
  }

  if (
    normalizedEvent.includes('auth') ||
    eventTypeHasEveryPart(normalizedEvent, ['login']) ||
    eventTypeHasEveryPart(normalizedEvent, ['logout']) ||
    eventTypeHasEveryPart(normalizedEvent, ['logged', 'out'])
  ) {
    return true;
  }

  return false;
};

const isBusinessRecentEventType = (normalizedEvent: string) =>
  normalizedEvent.includes('user') ||
  normalizedEvent.includes('worker') ||
  normalizedEvent.includes('vehicle') ||
  normalizedEvent.includes('breakdown') ||
  normalizedEvent.includes('maintenance') ||
  normalizedEvent.includes('shift') ||
  normalizedEvent.includes('order') ||
  isPasswordOrFirstLoginEvent(normalizedEvent);

const shouldIncludeRecentEvent = (input: JsonRecord, type: string) => {
  const normalizedEvent = normalizeEventType(type);
  if (isIgnorableRecentEventType(normalizedEvent)) {
    return false;
  }

  if (isBusinessRecentEventType(normalizedEvent)) {
    return true;
  }

  const sourceTitle = readOptionalString(input.title) ?? '';
  const sourceDescription = readOptionalString(input.description) ?? '';
  if (
    normalizedEvent.includes('system') ||
    normalizedEvent.includes('internal') ||
    isRawEventText(sourceTitle, type) ||
    isRawEventText(sourceDescription, type) ||
    isGenericEventText(sourceTitle) ||
    isGenericEventText(sourceDescription)
  ) {
    return false;
  }

  return true;
};

const toRecentPresentation = (
  input: JsonRecord,
  type: string,
  records: readonly JsonRecord[] = [],
): RecentEventPresentation => {
  const normalized = type.toLowerCase();
  const normalizedEvent = normalizeEventType(type);
  if (normalizedEvent.includes('order')) {
    if (isOrderCancellationEvent(input, normalizedEvent, records)) {
      return {
        accent: 'red',
        defaultDescription: 'Замовлення скасовано',
        defaultTitle: 'Замовлення скасовано',
        fallback: '×',
        icon: { ios: 'xmark.circle', android: 'cancel', web: 'cancel' },
      };
    }
    if (isOrderReassignmentEvent(input, normalizedEvent)) {
      return {
        accent: 'blue',
        defaultDescription: 'Борт перепризначено',
        defaultTitle: 'Перепризначив борт',
        fallback: '↔',
        icon: { ios: 'arrow.triangle.2.circlepath', android: 'sync_alt', web: 'sync_alt' },
      };
    }
    if (isOrderAssignmentEvent(input, normalizedEvent, records)) {
      return {
        accent: 'green',
        defaultDescription: 'Борт призначено на замовлення',
        defaultTitle: 'Призначив борт на замовлення',
        fallback: '+',
        icon: { ios: 'car.circle', android: 'add_circle', web: 'add_circle' },
      };
    }
    if (eventTypeHasEveryPart(normalizedEvent, ['complete'])) {
      return {
        accent: 'green',
        defaultDescription: 'Статус замовлення змінено',
        defaultTitle: 'Статус замовлення змінено',
        fallback: '✓',
        icon: { ios: 'checkmark.circle', android: 'check_circle', web: 'check_circle' },
      };
    }
    if (
      eventTypeHasEveryPart(normalizedEvent, ['status'])
    ) {
      return {
        accent: 'blue',
        defaultDescription: 'Статус замовлення змінено',
        defaultTitle: 'Статус замовлення змінено',
        fallback: '↔',
        icon: { ios: 'arrow.triangle.2.circlepath', android: 'sync_alt', web: 'sync_alt' },
      };
    }
    if (eventTypeHasEveryPart(normalizedEvent, ['create'])) {
      return {
        accent: 'green',
        defaultDescription: 'Замовлення створено',
        defaultTitle: 'Створено замовлення',
        fallback: '+',
        icon: { ios: 'document.badge.plus', android: 'note_add', web: 'note_add' },
      };
    }
    return {
      accent: 'blue',
      defaultDescription: 'Дані замовлення оновлено',
      defaultTitle: 'Дані замовлення оновлено',
      fallback: '✎',
      icon: { ios: 'pencil', android: 'edit', web: 'edit' },
    };
  }
  if (isPasswordOrFirstLoginEvent(normalizedEvent)) {
    return {
      accent: 'green',
      defaultDescription: 'Перший вхід завершено',
      defaultTitle: 'Пароль змінено',
      fallback: '👥',
      icon: { ios: 'person.2', android: 'group', web: 'group' },
    };
  }
  if (
    normalizedEvent === 'vehicle.breakdown' ||
    normalizedEvent === 'vehicle.maintenance.started' ||
    normalizedEvent === 'vehicle.maintenance.start' ||
    normalizedEvent === 'vehicle.breakdown.reported'
  ) {
    return {
      accent: 'blue',
      defaultDescription: 'Борт переведено в ремонт',
      defaultTitle: 'Борт переведено в ремонт',
      fallback: '🚘',
      icon: { ios: 'car', android: 'directions_car', web: 'directions_car' },
    };
  }
  if (
    normalizedEvent === 'vehicle.restored' ||
    normalizedEvent === 'vehicle.restore' ||
    normalizedEvent === 'vehicle.maintenance.completed' ||
    normalizedEvent === 'vehicle.maintenance.complete'
  ) {
    return {
      accent: 'blue',
      defaultDescription: 'Автомобіль знову доступний для роботи',
      defaultTitle: 'Борт повернуто в роботу',
      fallback: '🚘',
      icon: { ios: 'car', android: 'directions_car', web: 'directions_car' },
    };
  }
  if (normalizedEvent === 'vehicle.created' || normalizedEvent === 'vehicle.create') {
    return {
      accent: 'blue',
      defaultDescription: 'Борт додано до автопарку',
      defaultTitle: 'Борт створено',
      fallback: '🚘',
      icon: { ios: 'car', android: 'directions_car', web: 'directions_car' },
    };
  }
  if (normalizedEvent === 'vehicle.updated' || normalizedEvent === 'vehicle.update') {
    return {
      accent: 'blue',
      defaultDescription: 'Дані борта оновлено',
      defaultTitle: 'Борт оновлено',
      fallback: '🚘',
      icon: { ios: 'car', android: 'directions_car', web: 'directions_car' },
    };
  }
  if (
    normalizedEvent === 'vehicle.deactivated' ||
    normalizedEvent === 'vehicle.deactivate'
  ) {
    return {
      accent: 'blue',
      defaultDescription: 'Борт тимчасово недоступний для роботи',
      defaultTitle: 'Борт виведено з роботи',
      fallback: '🚘',
      icon: { ios: 'car', android: 'directions_car', web: 'directions_car' },
    };
  }
  if (
    normalizedEvent === 'vehicle.activated' ||
    normalizedEvent === 'vehicle.activate'
  ) {
    return {
      accent: 'blue',
      defaultDescription: 'Борт повернуто до активного автопарку',
      defaultTitle: 'Борт повернуто в роботу',
      fallback: '🚘',
      icon: { ios: 'car', android: 'directions_car', web: 'directions_car' },
    };
  }
  if (normalized.includes('user') || normalized.includes('worker')) {
    return {
      accent: 'green',
      defaultDescription: 'Оновлено дані користувача',
      defaultTitle: 'Подія користувача',
      fallback: '👥',
      icon: { ios: 'person.2', android: 'group', web: 'group' },
    };
  }
  if (
    normalized.includes('vehicle') ||
    normalized.includes('breakdown') ||
    normalized.includes('sanitation')
  ) {
    return {
      accent: 'blue',
      defaultDescription: 'Оновлено стан автомобіля',
      defaultTitle: 'Подія автопарку',
      fallback: '🚘',
      icon: { ios: 'car', android: 'directions_car', web: 'directions_car' },
    };
  }
  return {
    accent: 'orange',
    defaultDescription: 'Сталася подія в системі',
    defaultTitle: 'Системна подія',
    fallback: '☑',
    icon: { ios: 'checklist', android: 'assignment_turned_in', web: 'assignment_turned_in' },
  };
};

const normalizeRecentTitle = (value: string, type: string, presentation: RecentEventPresentation) => {
  if (isRawEventText(value, type)) {
    return presentation.defaultTitle;
  }
  const trimmed = value.trim();
  if (isGenericEventText(trimmed)) {
    return presentation.defaultTitle;
  }
  return trimmed;
};

const normalizeRecentDescription = (
  value: string,
  type: string,
  presentation: RecentEventPresentation,
) =>
  isRawEventText(value, type) || isGenericEventText(value)
    ? presentation.defaultDescription
    : value.trim();

const readCounter = (input: unknown, key: string) => {
  if (!isRecord(input)) {
    throw invalidResponse(`${key} is missing or invalid.`);
  }
  return {
    current: requiredNonNegativeInteger(input, 'current'),
    total: requiredNonNegativeInteger(input, 'total'),
  };
};

const readCurrent = (input: unknown, key: string) => {
  if (!isRecord(input)) {
    throw invalidResponse(`${key} is missing or invalid.`);
  }
  return requiredNonNegativeInteger(input, 'current');
};

const readMetrics = (input: unknown): AdminMetricCardModel[] => {
  if (!isRecord(input)) {
    throw invalidResponse('metrics is missing or invalid.');
  }
  const driversOnShift = readCounter(input.driversOnShift, 'driversOnShift');
  const availableVehicles = readCounter(
    input.availableVehicles,
    'availableVehicles',
  );
  const activeOrders = readCurrent(input.activeOrders, 'activeOrders');
  const attentionItems = readCurrent(input.attentionItems, 'attentionItems');

  return [
    {
      accent: 'green',
      current: driversOnShift.current,
      fallback: '👥',
      icon: { ios: 'person.2', android: 'group', web: 'group' },
      label: 'Водії у зміні',
      status: 'Активно',
      total: driversOnShift.total,
    },
    {
      accent: 'green',
      current: availableVehicles.current,
      fallback: '🚘',
      icon: { ios: 'car', android: 'directions_car', web: 'directions_car' },
      label: 'Вільні авто',
      status: 'Готові до рейсу',
      total: availableVehicles.total,
    },
    {
      accent: 'blue',
      current: activeOrders,
      fallback: '☑',
      icon: { ios: 'checklist', android: 'assignment_turned_in', web: 'assignment_turned_in' },
      label: 'Активні замовлення',
      status: 'В роботі',
    },
    {
      accent: 'red',
      current: attentionItems,
      fallback: '!',
      icon: { ios: 'exclamationmark.triangle', android: 'warning', web: 'warning' },
      label: 'Проблемні ситуації',
      status: 'Потребують уваги',
    },
  ];
};

const readAttentionEvent = (input: unknown): AdminAttentionEvent => {
  if (!isRecord(input)) {
    throw invalidResponse('attention event is missing or invalid.');
  }
  const targetType = requiredString(input, 'targetType');
  if (targetType !== 'vehicle' && targetType !== 'order') {
    throw invalidResponse('attention event targetType is unsupported.');
  }
  const severity = requiredString(input, 'severity');
  if (severity !== 'danger' && severity !== 'warning') {
    throw invalidResponse('attention event severity is unsupported.');
  }
  const occurredAt = requiredString(input, 'occurredAt');
  if (!isValidIsoDate(occurredAt)) {
    throw invalidResponse('attention event occurredAt is invalid.');
  }
  const records = getEventRecords(input);
  const actorName = getAttentionActorName(records);
  const actorRole = getAttentionActorRole(records);
  const comment = getAttentionComment(records);
  const driver = getAttentionDriverSnapshot(records);
  const problem = getAttentionProblem(records);
  const updatedAt = getAttentionUpdatedAt(records);
  const vehicle =
    targetType === 'vehicle' ? getAttentionVehicleSnapshot(records) : undefined;

  return {
    ...(targetType === 'order' && input.badge === 'Прострочено'
      ? { pickupOverdue: { scheduledAt: null } } : {}),
    badge: requiredString(input, 'badge'),
    description: requiredString(input, 'description'),
    elapsed: formatElapsed(occurredAt),
    id: requiredString(input, 'id'),
    occurredAt,
    severity,
    targetId: requiredString(input, 'targetId'),
    targetType,
    title: requiredString(input, 'title'),
    ...(actorName ? { actorName } : {}),
    ...(actorRole ? { actorRole } : {}),
    ...(comment ? { comment } : {}),
    ...(driver ? { driver } : {}),
    ...(problem ? { problem } : {}),
    ...(updatedAt ? { updatedAt } : {}),
    ...(vehicle ? { vehicle } : {}),
  };
};

const readRecentEvent = (input: unknown): AdminRecentEvent | null => {
  if (!isRecord(input)) {
    throw invalidResponse('recent event is missing or invalid.');
  }
  const occurredAt = requiredString(input, 'occurredAt');
  const type = requiredString(input, 'type');
  if (!shouldIncludeRecentEvent(input, type)) {
    return null;
  }
  const records = getEventRecords(input);
  const presentation = toRecentPresentation(input, type, records);
  const formatted = formatRecentEventCopy(input, type, presentation);
  const normalizedEvent = normalizeEventType(type);
  const sourceTitle = requiredString(input, 'title');
  const sourceDescription = requiredString(input, 'description');
  const targetType = readOptionalString(input.targetType);
  const targetId = readOptionalString(input.targetId);
  const target: Pick<AdminRecentEvent, 'targetId' | 'targetType'> = {};
  if (targetId && targetType === 'order') {
    target.targetId = targetId;
    target.targetType = 'order';
  } else if (targetId && targetType === 'user') {
    target.targetId = targetId;
    target.targetType = 'user';
  } else if (targetId && targetType === 'vehicle') {
    target.targetId = targetId;
    target.targetType = 'vehicle';
  }
  if (isBusinessRecentEventType(normalizedEvent)) {
    const isUserEvent =
      normalizedEvent.includes('user') || normalizedEvent.includes('worker');
    const hasStructuredOrderAssignment =
      normalizedEvent.includes('order') &&
      (isOrderReassignmentEvent(input, normalizedEvent) ||
        isOrderAssignmentEvent(input, normalizedEvent, records)) &&
      Boolean(
        getTargetUserName(records) ||
        getVehicleOverviewLabel(records) ||
        getAssignmentVehicleIdentity(records, 'assignment') ||
        getAssignmentVehicleIdentity(records, 'previousAssignment'),
      );
    const canBuildCompleteUserDescription =
      isUserEvent && !isIncompleteBusinessDescription(formatted.description);
    const canUseSourceDescription =
      !hasStructuredOrderAssignment &&
      !canBuildCompleteUserDescription &&
      !isRawEventText(sourceDescription, type) &&
      !isGenericEventText(sourceDescription) &&
      !isIncompleteBusinessDescription(sourceDescription);
    const description = canUseSourceDescription
      ? normalizeMeaningfulBusinessDescription(type, sourceDescription)
      : formatted.description;
    if (isIncompleteBusinessDescription(description)) {
      return null;
    }
    return {
      accent: presentation.accent,
      description,
      fallback: presentation.fallback,
      icon: presentation.icon,
      id: requiredString(input, 'id'),
      occurredAt,
      time: formatEventTime(occurredAt),
      title: formatted.title,
      ...target,
    };
  }
  const normalizedTitle = normalizeRecentTitle(sourceTitle, type, presentation);
  const normalizedDescription = normalizeRecentDescription(
    sourceDescription,
    type,
    presentation,
  );
  const title =
    normalizedTitle === presentation.defaultTitle || isGenericEventText(sourceTitle)
      ? formatted.title
      : normalizedTitle;
  const description =
    normalizedDescription === presentation.defaultDescription ||
    isGenericEventText(sourceDescription)
      ? formatted.description
      : normalizedDescription;
  return {
    accent: presentation.accent,
    description,
    fallback: presentation.fallback,
    icon: presentation.icon,
    id: requiredString(input, 'id'),
    occurredAt,
    time: formatEventTime(occurredAt),
    title,
    ...target,
  };
};

const ASSIGNMENT_UPDATE_DEDUPLICATION_WINDOW_MS = 2 * 60_000;

const isDedicatedOrderAssignmentRecord = (input: JsonRecord) => {
  const type = readOptionalString(input.type);
  if (!type) {
    return false;
  }
  const normalizedEvent = normalizeEventType(type);
  return (
    normalizedEvent.includes('order') &&
    !normalizedEvent.includes('update') &&
    (isOrderReassignmentEvent(input, normalizedEvent) ||
      isOrderAssignmentEvent(input, normalizedEvent, getEventRecords(input)))
  );
};

const isRedundantGenericAssignmentUpdate = (
  input: JsonRecord,
  records: readonly JsonRecord[],
) => {
  const type = readOptionalString(input.type);
  const targetId = readOptionalString(input.targetId);
  const occurredAt = readOptionalString(input.occurredAt);
  if (
    !type ||
    !targetId ||
    !occurredAt ||
    !eventTypeHasEveryPart(normalizeEventType(type), ['order', 'update'])
  ) {
    return false;
  }

  const sourceTitle = readOptionalString(input.title) ?? '';
  const sourceDescription = readOptionalString(input.description) ?? '';
  if (!isGenericEventText(sourceTitle) && !isGenericEventText(sourceDescription)) {
    return false;
  }

  const eventTime = Date.parse(occurredAt);
  if (!Number.isFinite(eventTime)) {
    return false;
  }

  return records.some((candidate) => {
    if (
      candidate === input ||
      readOptionalString(candidate.targetId) !== targetId ||
      !isDedicatedOrderAssignmentRecord(candidate)
    ) {
      return false;
    }
    const candidateTime = Date.parse(readOptionalString(candidate.occurredAt) ?? '');
    return (
      Number.isFinite(candidateTime) &&
      Math.abs(candidateTime - eventTime) <= ASSIGNMENT_UPDATE_DEDUPLICATION_WINDOW_MS
    );
  });
};

const readRecentEvents = (input: readonly unknown[]) => {
  const records = input.map((event) => {
    if (!isRecord(event)) {
      throw invalidResponse('recent event is missing or invalid.');
    }
    return event;
  });

  return records
    .filter((event) => !isRedundantGenericAssignmentUpdate(event, records))
    .map(readRecentEvent)
    .filter((event): event is AdminRecentEvent => Boolean(event));
};

const readOverview = (input: unknown): AdminOverviewModel => {
  if (!isRecord(input)) {
    throw invalidResponse('overview is missing or invalid.');
  }
  requiredString(input, 'calculatedAt');
  if (!Array.isArray(input.attentionEvents) || !Array.isArray(input.recentEvents)) {
    throw invalidResponse('overview events are missing or invalid.');
  }
  return {
    attentionEvents: input.attentionEvents.map(readAttentionEvent),
    metrics: readMetrics(input.metrics),
    recentEvents: readRecentEvents(input.recentEvents),
  };
};

type PickupOverdueEventsPage = {
  events: AdminAttentionEvent[];
  hasMore: boolean;
  nextCursor: string | null;
};

const isTripUnderway = (order: JsonRecord) => {
  const stage =
    typeof order.tripStage === 'string'
      ? order.tripStage
      : typeof order.workflowStatus === 'string'
        ? order.workflowStatus
        : null;
  return (
    stage === 'departed_to_pickup' ||
    stage === 'arrived_pickup' ||
    stage === 'departed_to_destination' ||
    stage === 'completed'
  );
};

const readPickupOverdueEventsPage = (input: unknown): PickupOverdueEventsPage => {
  if (!isRecord(input) || !Array.isArray(input.data) || !isRecord(input.meta)) {
    throw invalidResponse('pickup overdue orders page is missing or invalid.');
  }

  const hasMore = input.meta.hasMore;
  const nextCursor = input.meta.nextCursor;
  if (typeof hasMore !== 'boolean') {
    throw invalidResponse('pickup overdue orders page meta.hasMore is missing or invalid.');
  }
  if (nextCursor !== null && typeof nextCursor !== 'string') {
    throw invalidResponse('pickup overdue orders page meta.nextCursor is missing or invalid.');
  }
  if (hasMore && (!nextCursor || nextCursor.length === 0)) {
    throw invalidResponse('pickup overdue orders page cursor is missing.');
  }

  const events = input.data.flatMap((order) => {
    if (!isRecord(order) || !Array.isArray(order.attentionReasons)) {
      return [];
    }
    if (isTripUnderway(order)) {
      return [];
    }
    const reason = order.attentionReasons.find(
      (candidate) =>
        isRecord(candidate) &&
        candidate.code === 'pickup_overdue' &&
        candidate.resolvedAt === null,
    );
    if (!reason || !isRecord(reason)) {
      return [];
    }

    return [
      {
        badge: 'Прострочено',
        description: 'Час подачі минув',
        pickupOverdue: {
          scheduledAt: typeof order.scheduledAt === 'string' && isValidIsoDate(order.scheduledAt)
            ? order.scheduledAt : null,
        },
        elapsed: formatElapsed(requiredString(reason, 'detectedAt')),
        id: requiredString(reason, 'id'),
        occurredAt: requiredString(reason, 'detectedAt'),
        severity: 'warning' as const,
        targetId: requiredString(order, 'id'),
        targetType: 'order' as const,
        title: `Замовлення №${requiredString(order, 'publicNumber')}`,
      },
    ];
  });

  return {
    events,
    hasMore,
    nextCursor: hasMore ? nextCursor : null,
  };
};

const mergeAttentionEvents = (
  serverEvents: readonly AdminAttentionEvent[],
  pickupOverdueEvents: readonly AdminAttentionEvent[],
) => [
  ...serverEvents.map((serverEvent) => {
    const pickupEvent = pickupOverdueEvents.find((candidate) =>
      candidate.id === serverEvent.id || (serverEvent.targetType === 'order'
        && serverEvent.targetId === candidate.targetId && serverEvent.badge === candidate.badge));
    return pickupEvent ? { ...serverEvent, pickupOverdue: pickupEvent.pickupOverdue } : serverEvent;
  }),
  ...pickupOverdueEvents.filter(
    (pickupOverdueEvent) =>
      !serverEvents.some(
        (serverEvent) =>
          serverEvent.id === pickupOverdueEvent.id ||
          (serverEvent.targetType === 'order' &&
            serverEvent.targetId === pickupOverdueEvent.targetId &&
            serverEvent.badge === pickupOverdueEvent.badge),
      ),
  ),
];

const readRecentEventsPage = (input: unknown): AdminRecentEventsPage => {
  if (!isRecord(input) || !Array.isArray(input.data) || !isRecord(input.meta)) {
    throw invalidResponse('events page is missing or invalid.');
  }

  const hasMore = input.meta.hasMore;
  const nextCursor = input.meta.nextCursor;
  if (typeof hasMore !== 'boolean') {
    throw invalidResponse('events page meta.hasMore is missing or invalid.');
  }
  if (nextCursor !== null && typeof nextCursor !== 'string') {
    throw invalidResponse('events page meta.nextCursor is missing or invalid.');
  }
  if (hasMore && (!nextCursor || nextCursor.length === 0)) {
    throw invalidResponse('events page cursor is missing.');
  }

  return {
    hasMore,
    items: readRecentEvents(input.data),
    nextCursor: hasMore ? nextCursor : null,
  };
};

const LOCAL_EVENT_DEDUPLICATION_WINDOW_MS = 2 * 60_000;

const mergeRecentEvents = (
  serverEvents: readonly AdminRecentEvent[],
  localEvents: readonly AdminRecentEvent[],
) => {
  const serverWithoutLocalDuplicates = serverEvents.filter((serverEvent) => {
    const serverTime = Date.parse(serverEvent.occurredAt);
    return !localEvents.some((localEvent) => {
      if (localEvent.title !== serverEvent.title) {
        return false;
      }
      const localTime = Date.parse(localEvent.occurredAt);
      return (
        Number.isFinite(serverTime) &&
        Number.isFinite(localTime) &&
        Math.abs(localTime - serverTime) <= LOCAL_EVENT_DEDUPLICATION_WINDOW_MS
      );
    });
  });

  const sortedEvents = [...localEvents, ...serverWithoutLocalDuplicates].sort(
    (left, right) => Date.parse(right.occurredAt) - Date.parse(left.occurredAt),
  );

  const uniqueEvents: AdminRecentEvent[] = [];
  for (const event of sortedEvents) {
    const eventTime = Date.parse(event.occurredAt);
    const hasEquivalentEvent = uniqueEvents.some((recordedEvent) => {
      if (
        recordedEvent.title !== event.title ||
        recordedEvent.description !== event.description
      ) {
        return false;
      }
      const recordedTime = Date.parse(recordedEvent.occurredAt);
      return (
        Number.isFinite(eventTime) &&
        Number.isFinite(recordedTime) &&
        Math.abs(eventTime - recordedTime) <= LOCAL_EVENT_DEDUPLICATION_WINDOW_MS
      );
    });
    if (!hasEquivalentEvent) {
      uniqueEvents.push(event);
    }
  }

  return uniqueEvents;
};

export class HttpAdminOverviewService implements AdminOverviewService {
  readonly pollingIntervalMs = 2_000;

  private readonly transport: ApiTransport;

  private readonly recentEventsJournal: AdminRecentEventsJournal | null;

  constructor(
    transport: ApiTransport,
    recentEventsJournal: AdminRecentEventsJournal | null = null,
  ) {
    this.transport = transport;
    this.recentEventsJournal = recentEventsJournal;
  }

  async getOverview(): Promise<AdminOverviewModel> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: '/api/v1/admin/overview',
    });
    const overview = readOverview(response);
    const pickupOverdueEvents = await this.listPickupOverdueEvents().catch(() => []);
    return {
      ...overview,
      attentionEvents: mergeAttentionEvents(
        overview.attentionEvents,
        pickupOverdueEvents,
      ),
      recentEvents: mergeRecentEvents(
        overview.recentEvents,
        this.recentEventsJournal?.getEvents() ?? [],
      ),
    };
  }

  private async listPickupOverdueEvents(): Promise<AdminAttentionEvent[]> {
    const events: AdminAttentionEvent[] = [];
    let cursor: string | null = null;

    do {
      const response = await this.transport.request<unknown>({
        authenticated: true,
        method: 'GET',
        path: '/api/v1/orders',
        query: {
          attentionReason: 'pickup_overdue',
          ...(cursor ? { cursor } : {}),
          limit: 100,
        },
        responseMode: 'envelope',
      });
      const page = readPickupOverdueEventsPage(response);
      events.push(...page.events);
      cursor = page.nextCursor;
    } while (cursor);

    return events;
  }

  async listRecentEventsPage(
    options: AdminRecentEventsPageOptions = {},
  ): Promise<AdminRecentEventsPage> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: '/api/v1/admin/events',
      query: {
        ...(options.cursor ? { cursor: options.cursor } : {}),
        limit: options.limit ?? 20,
      },
      responseMode: 'envelope',
    });

    return readRecentEventsPage(response);
  }

  subscribe(listener: () => void): () => void {
    return this.recentEventsJournal?.subscribe(listener) ?? (() => undefined);
  }
}
