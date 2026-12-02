import { ApiError, type ApiTransport } from '@project-fleet/api-client';

import {
  type AdminUserActivityItem,
  type AdminUserDetail,
  type AdminUserDisplayStatus,
  type AdminUserListItem,
  type AdminUserSystemStatus,
  type AdminUsersReadQuery,
  type AdminUsersService,
  type AdminUserSession,
  type AdminUsersCapability,
  type AdminWorkerRole,
  type CreateAdminUserInput,
  type CreateAdminUserResult,
  type DeleteAdminUserInput,
  type DeleteAdminUserResult,
  type ResetPasswordResult,
  type UpdateAdminUserDataInput,
} from '../../features/admin/adminUsersModel.ts';
import {
  type AdminRecentEventsJournal,
  userEventVisual,
} from './adminRecentEventsJournal.ts';

export interface MobileAdminUsersService extends AdminUsersService {
  readonly isReadOnly: boolean;
}

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const invalidResponse = (reason: string) =>
  new ApiError({
    kind: 'invalid_response',
    code: 'ADMIN_USERS_RESPONSE_INVALID',
    message: 'Сервер повернув некоректні дані працівників.',
    details: { reason },
  });

const requiredString = (value: JsonRecord, key: string) => {
  const candidate = value[key];
  if (typeof candidate !== 'string' || candidate.length === 0) {
    throw invalidResponse(`${key} is missing or invalid.`);
  }
  return candidate;
};

const nullableString = (value: JsonRecord, key: string) => {
  const candidate = value[key];
  if (candidate === null || candidate === undefined) {
    return null;
  }
  if (typeof candidate !== 'string') {
    throw invalidResponse(`${key} is invalid.`);
  }
  return candidate;
};

const requiredBoolean = (value: JsonRecord, key: string) => {
  const candidate = value[key];
  if (typeof candidate !== 'boolean') {
    throw invalidResponse(`${key} is missing or invalid.`);
  }
  return candidate;
};

const requiredPositiveInteger = (value: JsonRecord, key: string) => {
  const candidate = value[key];
  if (
    typeof candidate !== 'number' ||
    !Number.isInteger(candidate) ||
    candidate < 1
  ) {
    throw invalidResponse(`${key} is missing or invalid.`);
  }
  return candidate;
};

const readWorkerRole = (value: JsonRecord): AdminWorkerRole => {
  const role = requiredString(value, 'role');
  if (role !== 'driver' && role !== 'logist' && role !== 'dispatcher') {
    throw invalidResponse('worker.role is unsupported.');
  }
  return role;
};

const readDisplayStatus = (value: JsonRecord): AdminUserDisplayStatus => {
  const accountStatus = requiredString(value, 'accountStatus');
  if (accountStatus === 'inactive') {
    return 'inactive';
  }
  if (accountStatus === 'password_change_required') {
    return 'password_change_required';
  }
  if (accountStatus !== 'active') {
    throw invalidResponse('worker.accountStatus is unsupported.');
  }

  const systemStatus = requiredString(value, 'systemStatus');
  if (
    systemStatus !== 'offline' &&
    systemStatus !== 'online' &&
    systemStatus !== 'on_shift'
  ) {
    throw invalidResponse('worker.systemStatus is unsupported.');
  }
  return systemStatus;
};

const readSystemStatus = (value: JsonRecord): AdminUserSystemStatus => {
  const systemStatus = requiredString(value, 'systemStatus');
  if (
    systemStatus !== 'offline' &&
    systemStatus !== 'online' &&
    systemStatus !== 'on_shift'
  ) {
    throw invalidResponse('worker.systemStatus is unsupported.');
  }
  return systemStatus;
};

const readListItem = (input: unknown): AdminUserListItem => {
  if (!isRecord(input)) {
    throw invalidResponse('worker is missing or invalid.');
  }

  return {
    avatarUrl: null,
    email: nullableString(input, 'email'),
    fullName: requiredString(input, 'fullName'),
    id: requiredString(input, 'id'),
    mustChangePassword: requiredBoolean(input, 'mustChangePassword'),
    phone: nullableString(input, 'phone'),
    role: readWorkerRole(input),
    status: readDisplayStatus(input),
    version: requiredPositiveInteger(input, 'version'),
  };
};

const formatActivityTime = (occurredAt: string) => {
  const date = new Date(occurredAt);
  if (Number.isNaN(date.getTime())) {
    throw invalidResponse('activity.occurredAt is invalid.');
  }

  return date.toLocaleString('uk-UA', {
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    month: '2-digit',
  });
};

const normalizeActivityType = (type: string) =>
  type.trim().toLowerCase().replaceAll(/[_-]/g, '.');

const activityTypeHasEveryPart = (type: string, parts: readonly string[]) =>
  parts.every((part) => type.includes(part));

const isRawActivityText = (value: string, type: string) => {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return true;
  }
  const normalizedValue = normalizeActivityType(trimmed);
  const normalizedType = normalizeActivityType(type);
  return (
    normalizedValue === normalizedType ||
    /^[a-z]+(?:[._-][a-z0-9]+)+$/i.test(trimmed)
  );
};

const getDefaultActivityDescription = (type: string, description: string) => {
  const normalizedType = normalizeActivityType(type);
  const normalizedDescription = normalizeActivityType(description);
  const searchableActivity = `${normalizedType}.${normalizedDescription}`;

  if (
    activityTypeHasEveryPart(searchableActivity, ['shift', 'force', 'end']) ||
    activityTypeHasEveryPart(searchableActivity, ['shift', 'breakdown'])
  ) {
    return 'Зміну завершено достроково';
  }
  if (
    activityTypeHasEveryPart(searchableActivity, ['shift', 'start']) ||
    activityTypeHasEveryPart(searchableActivity, ['shift', 'created'])
  ) {
    return 'Зміну розпочато';
  }
  if (
    activityTypeHasEveryPart(searchableActivity, ['shift', 'end']) ||
    activityTypeHasEveryPart(searchableActivity, ['shift', 'completed'])
  ) {
    return 'Зміну завершено';
  }
  if (
    activityTypeHasEveryPart(searchableActivity, ['auth', 'login']) &&
    !searchableActivity.includes('first.login')
  ) {
    return 'Вхід виконано';
  }
  if (
    activityTypeHasEveryPart(searchableActivity, ['auth', 'logout']) ||
    activityTypeHasEveryPart(searchableActivity, ['auth', 'logged', 'out'])
  ) {
    return 'Вихід з акаунта';
  }
  if (
    (activityTypeHasEveryPart(searchableActivity, ['password', 'change']) &&
      !searchableActivity.includes('required')) ||
    activityTypeHasEveryPart(searchableActivity, ['first', 'login', 'complete'])
  ) {
    return 'Пароль змінено';
  }
  if (
    activityTypeHasEveryPart(searchableActivity, ['password', 'reset']) &&
    activityTypeHasEveryPart(searchableActivity, ['admin'])
  ) {
    return 'Пароль скинуто адміністратором';
  }
  if (normalizedType === 'user.created' || normalizedType === 'worker.created') {
    return 'Користувача створено';
  }
  if (normalizedType === 'user.updated' || normalizedType === 'worker.updated') {
    return 'Дані користувача оновлено';
  }
  if (
    normalizedType === 'user.activated' ||
    normalizedType === 'worker.activated'
  ) {
    return 'Користувача активовано';
  }
  if (
    normalizedType === 'user.deactivated' ||
    normalizedType === 'worker.deactivated'
  ) {
    return 'Користувача деактивовано';
  }
  if (searchableActivity.includes('shift.')) {
    return 'Оновлено зміну';
  }
  if (searchableActivity.includes('vehicle.')) {
    return 'Оновлено борт';
  }
  return 'Оновлено активність';
};

const normalizeActivityDescription = (value: string, type: string) =>
  isRawActivityText(value, type)
    ? getDefaultActivityDescription(type, value)
    : value.trim();

type DriverActivityKind =
  | 'first_login'
  | 'login'
  | 'logout'
  | 'password_changed'
  | 'password_reset'
  | 'shift_ended'
  | 'shift_force_ended'
  | 'shift_started'
  | 'unknown';

const getDriverActivityKind = (
  type: string,
  description: string,
): DriverActivityKind => {
  const searchableActivity = `${normalizeActivityType(type)}.${normalizeActivityType(description)}`;

  if (
    activityTypeHasEveryPart(searchableActivity, ['shift', 'force', 'end']) ||
    activityTypeHasEveryPart(searchableActivity, ['shift', 'breakdown'])
  ) {
    return 'shift_force_ended';
  }
  if (
    activityTypeHasEveryPart(searchableActivity, ['shift', 'start']) ||
    activityTypeHasEveryPart(searchableActivity, ['shift', 'created'])
  ) {
    return 'shift_started';
  }
  if (
    activityTypeHasEveryPart(searchableActivity, ['shift', 'end']) ||
    activityTypeHasEveryPart(searchableActivity, ['shift', 'completed'])
  ) {
    return 'shift_ended';
  }
  if (
    activityTypeHasEveryPart(searchableActivity, ['auth', 'login']) &&
    searchableActivity.includes('first.login')
  ) {
    return 'first_login';
  }
  if (activityTypeHasEveryPart(searchableActivity, ['auth', 'login'])) {
    return 'login';
  }
  if (
    activityTypeHasEveryPart(searchableActivity, ['auth', 'logout']) ||
    activityTypeHasEveryPart(searchableActivity, ['auth', 'logged', 'out'])
  ) {
    return 'logout';
  }
  if (
    activityTypeHasEveryPart(searchableActivity, ['password', 'reset']) &&
    activityTypeHasEveryPart(searchableActivity, ['admin'])
  ) {
    return 'password_reset';
  }
  if (
    (activityTypeHasEveryPart(searchableActivity, ['password', 'change']) &&
      !searchableActivity.includes('required')) ||
    activityTypeHasEveryPart(searchableActivity, ['first', 'login', 'complete'])
  ) {
    return 'password_changed';
  }
  return 'unknown';
};

const optionalString = (value: JsonRecord, key: string) => {
  const candidate = value[key];
  return typeof candidate === 'string' && candidate.trim().length > 0
    ? candidate.trim()
    : undefined;
};

const firstString = (
  records: readonly JsonRecord[],
  keys: readonly string[],
) => {
  for (const record of records) {
    for (const key of keys) {
      const value = optionalString(record, key);
      if (value) {
        return value;
      }
    }
  }
  return undefined;
};

const readActivityDetails = (input: JsonRecord) =>
  isRecord(input.details) ? input.details : {};

const vehicleContextFromActivityDetails = (details: JsonRecord) => {
  const vehicle = isRecord(details.vehicle) ? details.vehicle : null;
  const shift = isRecord(details.shift) ? details.shift : null;
  const records = [details, vehicle, shift].filter(
    (value): value is JsonRecord => value !== null,
  );
  const name = firstString(records, ['vehicleName', 'name']);
  const registrationNumber = firstString(records, [
    'registrationNumber',
    'vehicleRegistrationNumber',
    'vehiclePlate',
    'plateNumber',
  ]);

  return [name, registrationNumber].filter(Boolean).join(' · ') || undefined;
};

const breakdownReasonLabel = (reason: string) => {
  const normalized = reason.trim().toLocaleLowerCase('uk-UA');
  const labels: Record<string, string> = {
    accident: 'ДТП',
    crash: 'ДТП',
    electrical: 'Електрообладнання',
    engine: 'Двигун',
    other: 'Інша причина',
    road_accident: 'ДТП',
    wheel: 'Колесо',
  };
  return labels[normalized] ?? reason.trim();
};

const breakdownReasonFromActivityDetails = (details: JsonRecord) => {
  const breakdown = isRecord(details.breakdown) ? details.breakdown : null;
  const records = [details, breakdown].filter(
    (value): value is JsonRecord => value !== null,
  );
  const reason = firstString(records, [
    'breakdownReason',
    'endReason',
    'maintenanceReason',
    'reason',
  ]);
  return reason ? breakdownReasonLabel(reason) : undefined;
};

const activityContext = (
  type: string,
  description: string,
  details: JsonRecord,
) => {
  const kind = getDriverActivityKind(type, description);
  const vehicle = vehicleContextFromActivityDetails(details);

  if (kind === 'shift_started' || kind === 'shift_ended') {
    return vehicle;
  }

  if (kind === 'shift_force_ended') {
    const reason = breakdownReasonFromActivityDetails(details);
    return [vehicle, reason ? `Поломка: ${reason}` : 'Поломка']
      .filter(Boolean)
      .join(' · ');
  }

  if (kind === 'logout') {
    return details.activeShiftPreserved === true ||
      optionalString(details, 'activeShiftId')
      ? 'Зміну не завершено'
      : undefined;
  }

  if (kind === 'password_changed') {
    return 'Перший вхід завершено';
  }

  if (kind === 'password_reset') {
    return 'Тимчасовий пароль видано';
  }

  if (kind === 'first_login' || details.firstLogin === true) {
    return 'Перший вхід';
  }

  return undefined;
};

const readActivity = (input: unknown): AdminUserActivityItem => {
  if (!isRecord(input)) {
    throw invalidResponse('activity item is missing or invalid.');
  }

  const tone = requiredString(input, 'tone');
  if (tone !== 'neutral' && tone !== 'warning' && tone !== 'danger') {
    throw invalidResponse('activity.tone is unsupported.');
  }
  const occurredAt = requiredString(input, 'occurredAt');
  const type = requiredString(input, 'type');
  const description = requiredString(input, 'description');
  const details = readActivityDetails(input);

  return {
    context: activityContext(type, description, details),
    description: normalizeActivityDescription(description, type),
    id: requiredString(input, 'id'),
    timeLabel: formatActivityTime(occurredAt),
    tone: tone === 'neutral' ? 'info' : tone,
  };
};

const readDetail = (input: unknown): AdminUserDetail => {
  if (!isRecord(input)) {
    throw invalidResponse('worker detail is missing or invalid.');
  }

  const listItem = readListItem(input);
  const activeShiftValue = input.activeShift;
  if (activeShiftValue !== null && !isRecord(activeShiftValue)) {
    throw invalidResponse('worker.activeShift is invalid.');
  }
  const activity = input.activity;
  if (!Array.isArray(activity)) {
    throw invalidResponse('worker.activity is missing or invalid.');
  }

  return {
    ...listItem,
    accountStatus:
      listItem.status === 'inactive'
        ? 'inactive'
        : listItem.status === 'password_change_required'
          ? 'password_change_required'
          : 'active',
    activeShift: activeShiftValue
      ? {
          id: requiredString(activeShiftValue, 'id'),
          number: requiredPositiveInteger(activeShiftValue, 'number'),
          startedAt: requiredString(activeShiftValue, 'startedAt'),
          vehicle: readActiveShiftVehicle(activeShiftValue),
        }
      : null,
    activity: activity.map(readActivity),
    role: readWorkerRole(input),
    systemStatus: readSystemStatus(input),
  };
};

const readActiveShiftVehicle = (shift: JsonRecord) => {
  if (!isRecord(shift.vehicle)) {
    throw invalidResponse('worker.activeShift.vehicle is missing or invalid.');
  }

  return {
    id: requiredString(shift.vehicle, 'id'),
    name: requiredString(shift.vehicle, 'name'),
    registrationNumber: requiredString(shift.vehicle, 'registrationNumber'),
  };
};

const readActivityList = (input: unknown): AdminUserActivityItem[] => {
  if (!Array.isArray(input)) {
    throw invalidResponse('worker activity list is missing or invalid.');
  }
  return input.map(readActivity);
};

const toQuery = (input: Partial<AdminUsersReadQuery>) => {
  const query: Record<string, boolean | number | string | undefined> = {
    limit: 100,
    search: input.query?.trim() || undefined,
  };

  if (input.role && input.role !== 'all') {
    query.role = input.role;
  }

  if (input.status === 'active') {
    query.isActive = true;
  } else if (input.status === 'inactive') {
    query.isActive = false;
  } else if (input.status === 'password_change_required') {
    query.isActive = true;
    query.mustChangePassword = true;
  }

  return query;
};

const createIdempotencyKey = () =>
  `mobile-admin-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 14)}`;

const workerRoleLabels: Record<AdminWorkerRole, string> = {
  dispatcher: 'Диспетчер',
  driver: 'Водій',
  logist: 'Логіст',
};

const workerEventDescription = (user: {
  fullName: string;
  role: AdminWorkerRole;
}) => `${user.fullName} · ${workerRoleLabels[user.role]}`;

const splitFullName = (fullName: string) => {
  const [firstName, ...lastNameParts] = fullName.trim().split(/\s+/);
  const lastName = lastNameParts.join(' ');
  if (!firstName || !lastName) {
    throw new ApiError({
      kind: 'validation',
      code: 'WORKER_NAME_INVALID',
      message: 'Вкажіть ім’я та прізвище працівника.',
    });
  }
  return { firstName, lastName };
};

const toDetailFromWorker = (input: unknown): AdminUserDetail => {
  if (!isRecord(input)) {
    throw invalidResponse('worker is missing or invalid.');
  }
  const listItem = readListItem(input);
  return {
    ...listItem,
    accountStatus:
      listItem.status === 'inactive'
        ? 'inactive'
        : listItem.status === 'password_change_required'
          ? 'password_change_required'
          : 'active',
    activeShift: null,
    activity: [],
    role: readWorkerRole(input),
    systemStatus: readSystemStatus(input),
  };
};

const matchesPatchIntent = (
  user: AdminUserDetail,
  body: Record<string, string | number | null | undefined>,
) => {
  if (typeof body.role === 'string' && user.role !== body.role) {
    return false;
  }

  if (body.phone !== undefined && user.phone !== body.phone) {
    return false;
  }

  if (body.email !== undefined && user.email !== body.email) {
    return false;
  }

  if (
    typeof body.firstName === 'string' &&
    typeof body.lastName === 'string' &&
    user.fullName !== `${body.firstName} ${body.lastName}`
  ) {
    return false;
  }

  return true;
};

const readCreateResult = (input: unknown): CreateAdminUserResult => {
  if (!isRecord(input) || !isRecord(input.user) || !isRecord(input.initialCredentials)) {
    throw invalidResponse('create worker response is missing required data.');
  }
  const temporaryPassword = requiredString(
    input.initialCredentials,
    'temporaryPassword',
  );
  requiredString(input.initialCredentials, 'login');
  requiredString(input.initialCredentials, 'expiresAt');
  return { temporaryPassword, user: toDetailFromWorker(input.user) };
};

const readResetResult = (input: unknown) => {
  if (!isRecord(input)) {
    throw invalidResponse('reset-password response is missing or invalid.');
  }
  requiredString(input, 'expiresAt');
  return {
    temporaryPassword: requiredString(input, 'temporaryPassword'),
    userId: requiredString(input, 'userId'),
  };
};

const readSessionsRevoked = (input: unknown) => {
  if (!isRecord(input)) {
    throw invalidResponse('session command response is missing or invalid.');
  }
  const sessionsRevoked = input.sessionsRevoked;
  if (
    typeof sessionsRevoked !== 'number' ||
    !Number.isInteger(sessionsRevoked) ||
    sessionsRevoked < 0
  ) {
    throw invalidResponse('sessionsRevoked is missing or invalid.');
  }
  return sessionsRevoked;
};

const formatSessionTime = (value: string) => formatActivityTime(value);

const readSession = (input: unknown): AdminUserSession => {
  if (!isRecord(input)) {
    throw invalidResponse('auth session is missing or invalid.');
  }
  const status = requiredString(input, 'status');
  if (status !== 'active' && status !== 'revoked' && status !== 'expired') {
    throw invalidResponse('auth session status is unsupported.');
  }
  const device = input.device;
  const deviceLabel = isRecord(device)
    ? [nullableString(device, 'platform'), nullableString(device, 'appVersion')]
        .filter(Boolean)
        .join(' · ') || 'Пристрій не визначено'
    : 'Пристрій не визначено';
  return {
    deviceLabel,
    expiresAtLabel: formatSessionTime(requiredString(input, 'expiresAt')),
    id: requiredString(input, 'id'),
    lastUsedAtLabel: formatSessionTime(requiredString(input, 'lastUsedAt')),
    status,
  };
};

/**
 * Core API adapter for the existing mobile admin UI. Every state-changing
 * command receives a newly generated Idempotency-Key at this boundary.
 */
export class HttpAdminUsersService implements MobileAdminUsersService {
  readonly capabilities: Readonly<Record<AdminUsersCapability, boolean>>;
  readonly isReadOnly = false;

  private readonly transport: ApiTransport;

  private readonly scope: 'admin' | 'logist';

  private readonly recentEventsJournal: AdminRecentEventsJournal | null;

  constructor(
    transport: ApiTransport,
    recentEventsJournal: AdminRecentEventsJournal | null = null,
    options: { scope?: 'admin' | 'logist' } = {},
  ) {
    this.transport = transport;
    this.recentEventsJournal = recentEventsJournal;
    this.scope = options.scope ?? 'admin';
    this.capabilities =
      this.scope === 'logist'
        ? {
            deletion: false,
            activation: true,
            edit: true,
            reset_password: true,
            role: false,
            sessions: true,
          }
        : {
            deletion: true,
            activation: true,
            edit: true,
            reset_password: true,
            role: true,
            sessions: true,
          };
  }

  private userPath(userId: string, suffix = '') {
    const encodedId = encodeURIComponent(userId);
    return this.scope === 'logist'
      ? `/api/v1/logist/resources/drivers/${encodedId}${suffix}`
      : `/api/v1/users/${encodedId}${suffix}`;
  }

  private assertAdminScope(action: string) {
    if (this.scope === 'logist') {
      throw new ApiError({
        kind: 'forbidden',
        code: 'ROLE_FORBIDDEN',
        message: `${action} доступна лише адміністратору.`,
        status: 403,
      });
    }
  }

  async listUsers(
    query: Partial<AdminUsersReadQuery> = {},
  ): Promise<AdminUserListItem[]> {
    this.assertAdminScope('Повний список користувачів');
    const response = await this.transport.request<unknown>({
      method: 'GET',
      path: '/api/v1/users',
      authenticated: true,
      query: toQuery(query),
    });
    if (!Array.isArray(response)) {
      throw invalidResponse('users list is missing or invalid.');
    }
    return response.map(readListItem);
  }

  async listLogistDrivers(): Promise<AdminUserListItem[]> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: '/api/v1/logist/resources/drivers',
      query: { limit: 100, status: 'all' },
    });
    if (!Array.isArray(response)) {
      throw invalidResponse('logist drivers list is missing or invalid.');
    }
    return response.map(readListItem);
  }

  async getUserById(userId: string): Promise<AdminUserDetail | null> {
    try {
      const response = await this.transport.request<unknown>({
        method: 'GET',
        path: this.userPath(userId),
        authenticated: true,
      });
      const detail = readDetail(response);
      return {
        ...detail,
        activity: await this.readUserActivity(userId, detail.activity),
      };
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'not_found') {
        return null;
      }
      throw error;
    }
  }

  async createUser(input: CreateAdminUserInput): Promise<CreateAdminUserResult> {
    this.assertAdminScope('Створення користувача');
    const { firstName, lastName } = splitFullName(input.fullName);
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: {
        email: input.email,
        firstName,
        lastName,
        phone: input.phone,
        role: input.role,
      },
      idempotencyKey: createIdempotencyKey(),
      method: 'POST',
      path: '/api/v1/users',
    });
    const result = readCreateResult(response);
    this.recentEventsJournal?.record({
      ...userEventVisual,
      description: workerEventDescription(result.user),
      title: 'Користувача створено',
    });
    return result;
  }

  async deleteUser(userId: string, input: DeleteAdminUserInput): Promise<DeleteAdminUserResult> {
    this.assertAdminScope('Видалення працівника');
    if (!input || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1 ||
      typeof input.idempotencyKey !== 'string' || !input.idempotencyKey.trim()) {
      throw new ApiError({
        kind: 'validation', code: 'VALIDATION_ERROR', status: 400,
        message: 'Оновіть дані працівника перед видаленням.',
      });
    }
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: { expectedVersion: input.expectedVersion },
      idempotencyKey: input.idempotencyKey,
      method: 'POST',
      path: this.userPath(userId, '/delete'),
    });
    if (!isRecord(response)) throw invalidResponse('delete response is invalid.');
    const result = {
      userId: requiredString(response, 'userId'),
      deletedAt: requiredString(response, 'deletedAt'),
    };
    if (result.userId !== userId || !Number.isFinite(Date.parse(result.deletedAt))) {
      throw invalidResponse('delete response identity or timestamp is invalid.');
    }
    // The persistent server journal owns this event, including idempotent replay.
    return result;
  }

  async resetPassword(userId: string): Promise<ResetPasswordResult> {
    const response = readResetResult(
      await this.transport.request<unknown>({
        authenticated: true,
        idempotencyKey: createIdempotencyKey(),
        method: 'POST',
        path: this.userPath(userId, '/reset-password'),
      }),
    );
    if (response.userId !== userId) {
      throw invalidResponse('reset-password response belongs to another worker.');
    }

    let user: AdminUserDetail | null = null;
    try {
      user = await this.getUserById(userId);
    } catch {
      // A successful reset must still reveal its one-time password exactly once.
    }
    if (user) {
      this.recentEventsJournal?.record({
        ...userEventVisual,
        description: `${user.fullName} · Тимчасовий пароль видано`,
        title: 'Пароль скинуто',
      });
    }
    return { temporaryPassword: response.temporaryPassword, user };
  }

  async updateUserRole(
    userId: string,
    role: AdminWorkerRole,
    expectedVersion?: number,
  ): Promise<AdminUserDetail> {
    if (this.scope === 'logist') {
      this.assertAdminScope('Зміна ролі');
    }
    const user = await this.patchUser(userId, { expectedVersion, role });
    this.recentEventsJournal?.record({
      ...userEventVisual,
      description: workerEventDescription(user),
      title: 'Змінено роль користувача',
    });
    return user;
  }

  async updateUserData(
    userId: string,
    input: UpdateAdminUserDataInput,
  ): Promise<AdminUserDetail> {
    const { firstName, lastName } = splitFullName(input.fullName);
    const user = await this.patchUser(userId, {
      email: input.email,
      expectedVersion: input.expectedVersion,
      firstName,
      lastName,
      phone: input.phone,
    });
    this.recentEventsJournal?.record({
      ...userEventVisual,
      description: `${user.fullName} · Змінено контактні дані`,
      title: 'Оновлено дані користувача',
    });
    return user;
  }

  async deactivateUser(
    userId: string,
    expectedVersion?: number,
  ): Promise<AdminUserDetail> {
    const user = await this.setUserActive(userId, expectedVersion, false);
    this.recentEventsJournal?.record({
      ...userEventVisual,
      description: workerEventDescription(user),
      title: 'Користувача деактивовано',
    });
    return user;
  }

  async activateUser(
    userId: string,
    expectedVersion?: number,
  ): Promise<AdminUserDetail> {
    const user = await this.setUserActive(userId, expectedVersion, true);
    this.recentEventsJournal?.record({
      ...userEventVisual,
      description: workerEventDescription(user),
      title: 'Користувача активовано',
    });
    return user;
  }

  async listUserSessions(userId: string): Promise<AdminUserSession[]> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: this.userPath(userId, '/sessions'),
    });
    if (!Array.isArray(response)) {
      throw invalidResponse('auth sessions list is missing or invalid.');
    }
    return response.map(readSession);
  }

  async revokeUserSession(userId: string, sessionId: string): Promise<number> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      idempotencyKey: createIdempotencyKey(),
      method: 'POST',
      path: this.userPath(
        userId,
        `/sessions/${encodeURIComponent(sessionId)}/revoke`,
      ),
    });
    return readSessionsRevoked(response);
  }

  async revokeAllUserSessions(userId: string): Promise<number> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      idempotencyKey: createIdempotencyKey(),
      method: 'POST',
      path: this.userPath(userId, '/sessions/revoke-all'),
    });
    return readSessionsRevoked(response);
  }

  async listUserActivity(userId: string): Promise<AdminUserActivityItem[]> {
    return readActivityList(await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: this.userPath(userId, '/activity'),
      query: { limit: 50 },
    }));
  }

  private async readUserActivity(
    userId: string,
    fallback: AdminUserActivityItem[],
  ): Promise<AdminUserActivityItem[]> {
    try {
      return await this.listUserActivity(userId);
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'not_found') {
        throw error;
      }
      return fallback;
    }
  }

  private async patchUser(
    userId: string,
    body: Record<string, string | number | null | undefined>,
  ) {
    const expectedVersion = body.expectedVersion;
    if (
      typeof expectedVersion !== 'number' ||
      !Number.isInteger(expectedVersion) ||
      expectedVersion < 1
    ) {
      throw new ApiError({
        kind: 'configuration',
        code: 'EXPECTED_VERSION_REQUIRED',
        message: 'Оновіть дані працівника перед внесенням змін.',
      });
    }
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body,
      idempotencyKey: createIdempotencyKey(),
      method: 'PATCH',
      path: this.userPath(userId),
    });

    try {
      return readDetail(response);
    } catch (responseError) {
      /*
       * The contract promises WorkerDetail here. Some staging deployments have
       * returned only Worker after successfully applying PATCH, which lacks the
       * activity and activeShift fields needed by this screen. Do not fabricate
       * a new version or retry PATCH: confirm the already accepted command with
       * the canonical detail read and use only matching server state.
       */
      const currentUser = await this.getUserById(userId);
      if (currentUser && matchesPatchIntent(currentUser, body)) {
        return currentUser;
      }

      throw responseError;
    }
  }

  private async setUserActive(
    userId: string,
    expectedVersion: number | undefined,
    isActive: boolean,
  ) {
    if (
      typeof expectedVersion !== 'number' ||
      !Number.isInteger(expectedVersion) ||
      expectedVersion < 1
    ) {
      throw new ApiError({
        kind: 'configuration',
        code: 'EXPECTED_VERSION_REQUIRED',
        message: 'Оновіть дані працівника перед внесенням змін.',
      });
    }
    const response = await this.transport.request<unknown>({
      authenticated: true,
      body: { expectedVersion },
      idempotencyKey: createIdempotencyKey(),
      method: 'POST',
      path: this.userPath(
        userId,
        `/${isActive ? 'activate' : 'deactivate'}`,
      ),
    });
    if (!isRecord(response) || !isRecord(response.user)) {
      throw invalidResponse('set-user-active response is missing user.');
    }
    return toDetailFromWorker(response.user);
  }
}
