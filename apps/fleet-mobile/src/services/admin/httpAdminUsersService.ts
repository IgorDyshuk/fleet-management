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
  type AdminWorkerRole,
  type CreateAdminUserInput,
  type CreateAdminUserResult,
  type ResetPasswordResult,
  type UpdateAdminUserDataInput,
} from '../../features/admin/adminUsersModel.ts';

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

const readActivity = (input: unknown): AdminUserActivityItem => {
  if (!isRecord(input)) {
    throw invalidResponse('activity item is missing or invalid.');
  }

  const tone = requiredString(input, 'tone');
  if (tone !== 'neutral' && tone !== 'warning' && tone !== 'danger') {
    throw invalidResponse('activity.tone is unsupported.');
  }
  const occurredAt = requiredString(input, 'occurredAt');

  return {
    description: requiredString(input, 'description'),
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
        }
      : null,
    activity: activity.map(readActivity),
    role: readWorkerRole(input),
    systemStatus: readSystemStatus(input),
  };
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
    query.mustChangePassword = false;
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
  readonly isReadOnly = false;

  private readonly transport: ApiTransport;

  constructor(transport: ApiTransport) {
    this.transport = transport;
  }

  async listUsers(
    query: Partial<AdminUsersReadQuery> = {},
  ): Promise<AdminUserListItem[]> {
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

  async getUserById(userId: string): Promise<AdminUserDetail | null> {
    try {
      const response = await this.transport.request<unknown>({
        method: 'GET',
        path: `/api/v1/users/${encodeURIComponent(userId)}`,
        authenticated: true,
      });
      return readDetail(response);
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'not_found') {
        return null;
      }
      throw error;
    }
  }

  async createUser(input: CreateAdminUserInput): Promise<CreateAdminUserResult> {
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
    return readCreateResult(response);
  }

  async resetPassword(userId: string): Promise<ResetPasswordResult> {
    const response = readResetResult(
      await this.transport.request<unknown>({
        authenticated: true,
        idempotencyKey: createIdempotencyKey(),
        method: 'POST',
        path: `/api/v1/users/${encodeURIComponent(userId)}/reset-password`,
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
    return { temporaryPassword: response.temporaryPassword, user };
  }

  async updateUserRole(
    userId: string,
    role: AdminWorkerRole,
    expectedVersion?: number,
  ): Promise<AdminUserDetail> {
    return this.patchUser(userId, { expectedVersion, role });
  }

  async updateUserData(
    userId: string,
    input: UpdateAdminUserDataInput,
  ): Promise<AdminUserDetail> {
    const { firstName, lastName } = splitFullName(input.fullName);
    return this.patchUser(userId, {
      email: input.email,
      expectedVersion: input.expectedVersion,
      firstName,
      lastName,
      phone: input.phone,
    });
  }

  async deactivateUser(
    userId: string,
    expectedVersion?: number,
  ): Promise<AdminUserDetail> {
    return this.setUserActive(userId, expectedVersion, false);
  }

  async activateUser(
    userId: string,
    expectedVersion?: number,
  ): Promise<AdminUserDetail> {
    return this.setUserActive(userId, expectedVersion, true);
  }

  async listUserSessions(userId: string): Promise<AdminUserSession[]> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path: `/api/v1/users/${encodeURIComponent(userId)}/sessions`,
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
      path: `/api/v1/users/${encodeURIComponent(userId)}/sessions/${encodeURIComponent(sessionId)}/revoke`,
    });
    return readSessionsRevoked(response);
  }

  async revokeAllUserSessions(userId: string): Promise<number> {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      idempotencyKey: createIdempotencyKey(),
      method: 'POST',
      path: `/api/v1/users/${encodeURIComponent(userId)}/sessions/revoke-all`,
    });
    return readSessionsRevoked(response);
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
      path: `/api/v1/users/${encodeURIComponent(userId)}`,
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
      path: `/api/v1/users/${encodeURIComponent(userId)}/${
        isActive ? 'activate' : 'deactivate'
      }`,
    });
    if (!isRecord(response) || !isRecord(response.user)) {
      throw invalidResponse('set-user-active response is missing user.');
    }
    return toDetailFromWorker(response.user);
  }
}
