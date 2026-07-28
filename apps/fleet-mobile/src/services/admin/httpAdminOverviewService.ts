import { ApiError, type ApiTransport } from '@project-fleet/api-client';

import type {
  AdminAttentionEvent,
  AdminMetricCardModel,
  AdminOverviewModel,
  AdminOverviewService,
  AdminRecentEvent,
} from '../../features/admin/adminOverviewModel.ts';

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
    trimmed === 'Дані користувача оновлено' ||
    trimmed === 'Дані борта оновлено' ||
    trimmed === 'Автомобіль переведено у ремонт' ||
    trimmed === 'Оновлено стан автомобіля'
  );
};

const compactParts = (parts: readonly (string | null | undefined)[]) =>
  parts
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(' · ');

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
    getRecords(record, ['actor', 'createdBy', 'reportedBy', 'updatedBy']),
  );

  return (
    getStringFromRecords(actorRecords, ['fullName', 'displayName', 'name']) ??
    getStringFromRecords(records, ['actorName', 'createdByName', 'reportedByName'])
  );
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
      title: 'Додано користувача',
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
      description: compactParts([userName, userRole]) || 'Пароль скинуто адміністратором',
      title: 'Пароль скинуто адміністратором',
    };
  }

  const changed = formatChangedFields(records, userFieldLabels);
  return {
    description:
      compactParts([userName, changed ? `Змінено ${changed}` : null]) ||
      'Оновлено дані користувача',
    title: 'Оновлено дані користувача',
  };
};

const formatVehicleEvent = (type: string, records: readonly JsonRecord[]) => {
  const vehicle = getVehicleIdentity(records);
  const serviceClass = getVehicleServiceClass(records);
  const beforeServiceClass = toHumanServiceClass(
    getChangedValue(records, 'serviceClass', 'before'),
  );
  const afterServiceClass = toHumanServiceClass(
    getChangedValue(records, 'serviceClass', 'after'),
  );
  const reason = getBreakdownReason(records);
  const driverName = getTargetUserName(records);

  if (eventTypeHasEveryPart(type, ['breakdown']) || eventTypeHasEveryPart(type, ['maintenance', 'start'])) {
    return {
      description: compactParts([vehicle, reason]) || 'Борт переведено в ремонт',
      title: 'Борт переведено в ремонт',
    };
  }

  if (eventTypeHasEveryPart(type, ['maintenance', 'complete']) || eventTypeHasEveryPart(type, ['restore'])) {
    return {
      description: compactParts([vehicle, reason]) || 'Борт повернуто в роботу',
      title: 'Борт повернуто в роботу',
    };
  }

  if (eventTypeHasEveryPart(type, ['created']) || eventTypeHasEveryPart(type, ['create'])) {
    return {
      description: compactParts([vehicle, serviceClass]) || 'Борт додано до автопарку',
      title: 'Додано борт',
    };
  }

  if (eventTypeHasEveryPart(type, ['driver', 'assigned']) || eventTypeHasEveryPart(type, ['assign', 'driver'])) {
    return {
      description: compactParts([driverName, vehicle]) || 'Водія закріплено за бортом',
      title: 'Водія закріплено за бортом',
    };
  }

  if (eventTypeHasEveryPart(type, ['driver', 'unassigned']) || eventTypeHasEveryPart(type, ['unassign', 'driver'])) {
    return {
      description: compactParts([driverName, vehicle]) || 'Водія знято з борта',
      title: 'Водія знято з борта',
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
      title: 'Борт активовано',
    };
  }

  const changed = beforeServiceClass && afterServiceClass
    ? `${beforeServiceClass} → ${afterServiceClass}`
    : formatChangedFields(records, vehicleFieldLabels);
  return {
    description:
      compactParts([vehicle, changed ? `Змінено ${changed}` : null]) ||
      'Оновлено дані борта',
    title: 'Оновлено дані борта',
  };
};

const formatShiftEvent = (type: string, records: readonly JsonRecord[]) => {
  const driverName = getTargetUserName(records);
  const vehicle = getVehicleIdentity(records);
  const reason =
    toHumanBreakdownReason(getStringFromRecords(records, ['endReason', 'reason'])) ??
    getStringFromRecords(records, ['reasonLabel']);
  const description = compactParts([driverName, vehicle, reason]) || 'Оновлено зміну';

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

const formatOrderEvent = (type: string, records: readonly JsonRecord[]) => {
  const orderRecords = records.flatMap((record) =>
    getRecords(record, ['targetOrder', 'order', 'target']),
  );
  const orderNumber =
    getStringFromRecords(orderRecords, ['publicNumber', 'number', 'orderNumber']) ??
    getStringFromRecords(records, ['publicNumber', 'orderNumber']);
  const beforeStatus = getChangedValue(records, 'status', 'before');
  const afterStatus = getChangedValue(records, 'status', 'after');
  const statusChange = beforeStatus && afterStatus ? `${beforeStatus} → ${afterStatus}` : null;

  if (eventTypeHasEveryPart(type, ['created']) || eventTypeHasEveryPart(type, ['create'])) {
    return {
      description: orderNumber ? `Замовлення ${orderNumber}` : 'Замовлення додано до системи',
      title: 'Додано замовлення',
    };
  }

  return {
    description:
      compactParts([orderNumber ? `Замовлення ${orderNumber}` : null, statusChange]) ||
      'Оновлено стан замовлення',
    title: statusChange ? 'Статус замовлення змінено' : 'Оновлено замовлення',
  };
};

const formatRecentEventCopy = (
  input: JsonRecord,
  type: string,
  presentation: RecentEventPresentation,
) => {
  const normalizedEvent = normalizeEventType(type);
  const records = getEventRecords(input);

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
    return formatOrderEvent(normalizedEvent, records);
  }

  return {
    description: presentation.defaultDescription,
    title: presentation.defaultTitle,
  };
};

const toRecentPresentation = (type: string): RecentEventPresentation => {
  const normalized = type.toLowerCase();
  const normalizedEvent = normalizeEventType(type);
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
      defaultTitle: 'Додано борт',
      fallback: '🚘',
      icon: { ios: 'car', android: 'directions_car', web: 'directions_car' },
    };
  }
  if (normalizedEvent === 'vehicle.updated' || normalizedEvent === 'vehicle.update') {
    return {
      accent: 'blue',
      defaultDescription: 'Дані борта оновлено',
      defaultTitle: 'Оновлено дані борта',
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
      defaultTitle: 'Борт активовано',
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
  const comment = getAttentionComment(records);
  const driver = getAttentionDriverSnapshot(records);
  const problem = getAttentionProblem(records);
  const updatedAt = getAttentionUpdatedAt(records);
  const vehicle =
    targetType === 'vehicle' ? getAttentionVehicleSnapshot(records) : undefined;

  return {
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
    ...(comment ? { comment } : {}),
    ...(driver ? { driver } : {}),
    ...(problem ? { problem } : {}),
    ...(updatedAt ? { updatedAt } : {}),
    ...(vehicle ? { vehicle } : {}),
  };
};

const readRecentEvent = (input: unknown): AdminRecentEvent => {
  if (!isRecord(input)) {
    throw invalidResponse('recent event is missing or invalid.');
  }
  const occurredAt = requiredString(input, 'occurredAt');
  const type = requiredString(input, 'type');
  const presentation = toRecentPresentation(type);
  const formatted = formatRecentEventCopy(input, type, presentation);
  const sourceTitle = requiredString(input, 'title');
  const sourceDescription = requiredString(input, 'description');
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
  };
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
    recentEvents: input.recentEvents.map(readRecentEvent),
  };
};

export class HttpAdminOverviewService implements AdminOverviewService {
  private readonly transport: ApiTransport;

  constructor(transport: ApiTransport) {
    this.transport = transport;
  }

  async getOverview(): Promise<AdminOverviewModel> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: '/api/v1/admin/overview',
    });
    return readOverview(response);
  }
}
