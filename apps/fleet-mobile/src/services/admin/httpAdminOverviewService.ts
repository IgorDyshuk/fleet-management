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

const toRecentPresentation = (type: string): Pick<AdminRecentEvent, 'accent' | 'fallback' | 'icon'> => {
  const normalized = type.toLowerCase();
  if (normalized.includes('user') || normalized.includes('worker')) {
    return {
      accent: 'green',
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
      fallback: '🚘',
      icon: { ios: 'car', android: 'directions_car', web: 'directions_car' },
    };
  }
  return {
    accent: 'orange',
    fallback: '☑',
    icon: { ios: 'checklist', android: 'assignment_turned_in', web: 'assignment_turned_in' },
  };
};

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
  };
};

const readRecentEvent = (input: unknown): AdminRecentEvent => {
  if (!isRecord(input)) {
    throw invalidResponse('recent event is missing or invalid.');
  }
  const occurredAt = requiredString(input, 'occurredAt');
  return {
    ...toRecentPresentation(requiredString(input, 'type')),
    description: requiredString(input, 'description'),
    id: requiredString(input, 'id'),
    occurredAt,
    time: formatEventTime(occurredAt),
    title: requiredString(input, 'title'),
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
