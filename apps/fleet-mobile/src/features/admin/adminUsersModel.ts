import type { UserRole } from '@project-fleet/shared';

import {
  formatUkrainianPhone,
  isCompleteUkrainianPhone,
  normalizeUkrainianPhone,
} from '../../components/ukrainianPhone.ts';

export type AdminWorkerRole = Extract<
  UserRole,
  'dispatcher' | 'driver' | 'logist'
>;

export type AdminCreatableRole = AdminWorkerRole;

export type AdminUsersRoleFilter = 'all' | AdminWorkerRole;

export type AdminUsersPeopleFilter = AdminUsersRoleFilter | 'inactive';

export type AdminUsersStatusFilter =
  | 'active'
  | 'all'
  | 'inactive'
  | 'password_change_required';

export interface AdminUsersReadQuery {
  query: string;
  role: AdminUsersRoleFilter;
  status: AdminUsersStatusFilter;
}

export type AdminUserDisplayStatus =
  | 'inactive'
  | 'offline'
  | 'on_shift'
  | 'online'
  | 'password_change_required';

export type AdminUserAccountStatus =
  | 'active'
  | 'inactive'
  | 'password_change_required';

export type AdminUserSystemStatus = 'offline' | 'on_shift' | 'online';

export interface AdminUserListItem {
  avatarUrl: string | null;
  email: string | null;
  fullName: string;
  id: string;
  phone: string | null;
  role: UserRole;
  status: AdminUserDisplayStatus;
  version?: number;
  mustChangePassword?: boolean;
}

export interface AdminUserActiveShiftVehicle {
  id: string;
  name: string;
  registrationNumber: string;
}

export interface AdminUserActiveShift {
  id: string;
  number: number;
  startedAt: string;
  vehicle: AdminUserActiveShiftVehicle;
}

export type AdminUserSessionStatus = 'active' | 'expired' | 'revoked';

export interface AdminUserSession {
  deviceLabel: string;
  expiresAtLabel: string;
  id: string;
  lastUsedAtLabel: string;
  status: AdminUserSessionStatus;
}

export type AdminUserActivityTone = 'danger' | 'info' | 'success' | 'warning';

export interface AdminUserActivityItem {
  /** Short context shown under the primary action in the driver history. */
  context?: string;
  description: string;
  id: string;
  timeLabel: string;
  tone: AdminUserActivityTone;
}

export interface AdminUserDetail extends Omit<AdminUserListItem, 'role'> {
  accountStatus: AdminUserAccountStatus;
  activeShift: AdminUserActiveShift | null;
  activity: AdminUserActivityItem[];
  role: AdminWorkerRole;
  systemStatus: AdminUserSystemStatus;
}

export interface ResetPasswordResult {
  temporaryPassword: string;
  /** Reset is already successful even if a follow-up detail refresh fails. */
  user: AdminUserDetail | null;
}

export interface CreateAdminUserInput {
  email: string | null;
  fullName: string;
  phone: string | null;
  role: AdminCreatableRole;
}

export interface CreateAdminUserResult {
  temporaryPassword: string;
  user: AdminUserDetail;
}

export interface UpdateAdminUserDataInput {
  email: string | null;
  expectedVersion?: number;
  fullName: string;
  phone: string | null;
}

export interface DeleteAdminUserInput {
  expectedVersion: number;
  idempotencyKey: string;
}

export interface DeleteAdminUserResult {
  userId: string;
  deletedAt: string;
}

export type UserDeletionBlocker =
  | 'active_shift'
  | 'assigned_vehicle'
  | 'unfinished_work';

export type AdminUsersCapability =
  | 'activation'
  | 'deletion'
  | 'edit'
  | 'reset_password'
  | 'role'
  | 'sessions';

export interface AdminUsersService {
  /** HTTP read stage deliberately keeps mutation controls unavailable. */
  readonly capabilities?: Partial<Record<AdminUsersCapability, boolean>>;
  readonly isReadOnly?: boolean;
  activateUser(
    userId: string,
    expectedVersion?: number,
  ): Promise<AdminUserDetail>;
  createUser(input: CreateAdminUserInput): Promise<CreateAdminUserResult>;
  deleteUser?(
    userId: string,
    input: DeleteAdminUserInput,
  ): Promise<DeleteAdminUserResult>;
  deactivateUser(
    userId: string,
    expectedVersion?: number,
  ): Promise<AdminUserDetail>;
  /** History-only read; adapters without this endpoint may reuse the detail read. */
  listUserActivity?(userId: string): Promise<AdminUserActivityItem[]>;
  getUserById(userId: string): Promise<AdminUserDetail | null>;
  listUsers(query?: Partial<AdminUsersReadQuery>): Promise<AdminUserListItem[]>;
  /** Role-safe read projection used by the logist resources tab. */
  listLogistDrivers(): Promise<AdminUserListItem[]>;
  listUserSessions(userId: string): Promise<AdminUserSession[]>;
  revokeAllUserSessions(userId: string): Promise<number>;
  revokeUserSession(userId: string, sessionId: string): Promise<number>;
  resetPassword(userId: string): Promise<ResetPasswordResult>;
  updateUserData(
    userId: string,
    input: UpdateAdminUserDataInput,
  ): Promise<AdminUserDetail>;
  updateUserRole(
    userId: string,
    role: AdminWorkerRole,
    expectedVersion?: number,
  ): Promise<AdminUserDetail>;
}

export const canUseAdminUsersCapability = (
  service: AdminUsersService,
  capability: AdminUsersCapability,
) =>
  service.capabilities
    ? service.capabilities[capability] === true
    : capability !== 'deletion' && !service.isReadOnly;

export interface AdminUsersFilterInput {
  query: string;
  role: AdminUsersRoleFilter;
  status: AdminUsersStatusFilter;
  users: readonly AdminUserListItem[];
}

const WORKER_ROLES = new Set<UserRole>(['dispatcher', 'driver', 'logist']);
// Mock data is local in-memory state, so it must not simulate a network delay.
const MOCK_DELAY_MS = 0;

interface MockAdminUserRecord extends AdminUserListItem {
  activeShift: AdminUserActiveShift | null;
  activity: AdminUserActivityItem[];
}

export const adminRoleFilters = [
  { label: 'Усі', value: 'all' },
  { label: 'Водії', value: 'driver' },
  { label: 'Логісти', value: 'logist' },
  { label: 'Диспетчери', value: 'dispatcher' },
] as const satisfies readonly {
  label: string;
  value: AdminUsersRoleFilter;
}[];

export const adminPeopleFilters = [
  ...adminRoleFilters,
  { label: 'Деактивовані', value: 'inactive' },
] as const satisfies readonly {
  label: string;
  value: AdminUsersPeopleFilter;
}[];

export const adminUserRoleLabels: Record<AdminWorkerRole, string> = {
  dispatcher: 'Диспетчер',
  driver: 'Водій',
  logist: 'Логіст',
};

export const adminUserStatusLabels: Record<AdminUserDisplayStatus, string> = {
  inactive: 'Неактивний',
  offline: 'Офлайн',
  on_shift: 'У зміні',
  online: 'Онлайн',
  password_change_required: 'Потрібна зміна пароля',
};

export const adminUserAccountStatusLabels: Record<
  AdminUserAccountStatus,
  string
> = {
  active: 'Активний',
  inactive: 'Неактивний',
  password_change_required: 'Потрібна зміна пароля',
};

export const adminUserSystemStatusLabels: Record<
  AdminUserSystemStatus,
  string
> = {
  offline: 'Офлайн',
  on_shift: 'У зміні',
  online: 'Онлайн',
};

const wait = (delayMs: number) =>
  delayMs <= 0
    ? Promise.resolve()
    : new Promise<void>((resolve) => {
        setTimeout(resolve, delayMs);
      });

const mockAdminUsers: MockAdminUserRecord[] = [
  {
    activeShift: {
      id: 'shift-driver-42',
      number: 42,
      startedAt: '2026-07-27T08:00:00.000+03:00',
      vehicle: {
        id: 'admin-vehicle-01',
        name: 'Mercedes-Benz Sprinter',
        registrationNumber: 'AA 1020 ВК',
      },
    },
    activity: [
      {
        description: 'Розпочав зміну',
        id: 'activity-driver-1-ready',
        timeLabel: 'Сьогодні, 08:00',
        tone: 'success',
      },
    ],
    avatarUrl: null,
    email: 'o.petrenko@fleet.ua',
    fullName: 'Олег Петренко',
    id: 'admin-worker-driver-1',
    phone: '+380 50 123 45 67',
    role: 'driver',
    status: 'on_shift',
  },
  {
    activeShift: null,
    activity: [
      {
        description: 'Доступний для призначення на зміну',
        id: 'activity-driver-2-shift',
        timeLabel: 'Сьогодні',
        tone: 'success',
      },
      {
        description: 'Остання зміна завершена',
        id: 'activity-driver-2-vehicle',
        timeLabel: 'Вчора',
        tone: 'info',
      },
    ],
    avatarUrl: null,
    email: null,
    fullName: 'Павло Бойко',
    id: 'admin-worker-driver-2',
    phone: '+380 66 444 55 66',
    role: 'driver',
    status: 'offline',
  },
  {
    activeShift: null,
    activity: [
      {
        description: 'Закріплена за бортом АА 3344 МР',
        id: 'activity-driver-3-vehicle',
        timeLabel: 'Сьогодні',
        tone: 'info',
      },
    ],
    avatarUrl: null,
    email: 'k.melnyk@fleet.ua',
    fullName: 'Катерина Мельник',
    id: 'admin-worker-driver-3',
    phone: '+380 67 333 44 55',
    role: 'driver',
    status: 'offline',
  },
];

const cloneAdminUser = (user: AdminUserListItem): AdminUserListItem => ({
  ...user,
});

const cloneActivity = (
  activity: readonly AdminUserActivityItem[],
): AdminUserActivityItem[] => activity.map((item) => ({ ...item }));

const cloneActiveShift = (
  shift: AdminUserActiveShift | null,
): AdminUserActiveShift | null => (shift
  ? { ...shift, vehicle: { ...shift.vehicle } }
  : null);

const cloneRecord = (user: MockAdminUserRecord): MockAdminUserRecord => ({
  ...cloneAdminUser(user),
  activeShift: cloneActiveShift(user.activeShift),
  activity: cloneActivity(user.activity),
});

const getAccountStatus = (
  user: MockAdminUserRecord,
): AdminUserAccountStatus => {
  if (user.status === 'inactive') {
    return 'inactive';
  }

  if (user.mustChangePassword || user.status === 'password_change_required') {
    return 'password_change_required';
  }

  return 'active';
};

const getSystemStatus = (user: MockAdminUserRecord): AdminUserSystemStatus => {
  if (user.activeShift) {
    return 'on_shift';
  }

  if (user.status === 'online') {
    return 'online';
  }

  if (user.status === 'on_shift') {
    return 'on_shift';
  }

  return 'offline';
};

const createDetail = (user: MockAdminUserRecord): AdminUserDetail => ({
  ...cloneAdminUser(user),
  accountStatus: getAccountStatus(user),
  activeShift: cloneActiveShift(user.activeShift),
  activity: cloneActivity(user.activity),
  role: user.role as AdminWorkerRole,
  systemStatus: getSystemStatus(user),
});

const createRecord = (user: AdminUserListItem): MockAdminUserRecord => ({
  ...cloneAdminUser(user),
  activeShift:
    user.status === 'on_shift'
      ? {
          id: `${user.id}-shift`,
          number: 1,
          startedAt: '2026-07-20T08:00:00.000+03:00',
          vehicle: {
            id: `${user.id}-vehicle`,
            name: 'Борт зміни',
            registrationNumber: 'Не вказано',
          },
        }
      : null,
  activity: [],
});

const createResetPassword = (userId: string) => {
  const suffix = userId.replace(/[^a-z0-9]/gi, '').slice(-4).toUpperCase();
  return `PF-${suffix || 'USER'}-${Math.floor(1000 + Math.random() * 9000)}`;
};

const createTemporaryPassword = () =>
  `PF-${Date.now().toString(36).slice(-4).toUpperCase()}-${Math.floor(
    1000 + Math.random() * 9000,
  )}`;

const addActivity = (
  user: MockAdminUserRecord,
  description: string,
  tone: AdminUserActivityTone,
) => {
  user.activity = [
    {
      description,
      id: `activity-${user.id}-${Date.now()}-${user.activity.length}`,
      timeLabel: 'Сьогодні',
      tone,
    },
    ...user.activity,
  ];
};

export const normalizeAdminUserFullName = (value: string) =>
  value.trim().replace(/\s+/g, ' ');

export const normalizeAdminUserEmail = (value: string | null) => {
  const normalized = value?.trim().toLocaleLowerCase('en-US') ?? '';
  return normalized || null;
};

export const normalizeAdminUserPhone = (value: string | null) => {
  return normalizeUkrainianPhone(value);
};

export const isValidAdminUserEmail = (value: string | null) =>
  !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export const isValidAdminUserPhone = (value: string | null) =>
  !value || isCompleteUkrainianPhone(value);

export const formatAdminUserPhone = (value: string | null) =>
  value ? formatUkrainianPhone(value) : null;

export const validateAdminUserDataInput = (
  input: UpdateAdminUserDataInput,
) => {
  const fullName = normalizeAdminUserFullName(input.fullName);
  const phone = normalizeAdminUserPhone(input.phone);
  const email = normalizeAdminUserEmail(input.email);

  return {
    email,
    errors: {
      contactRequired: false,
      email: !isValidAdminUserEmail(email),
      fullName: !fullName || fullName.length > 80,
      phone: !phone || !isValidAdminUserPhone(phone),
    },
    fullName,
    phone,
  };
};

export type AdminUsersActionErrorCode =
  | 'ACTIVE_SHIFT_CONFLICT'
  | 'USER_DELETION_BLOCKED'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'FORBIDDEN_ROLE'
  | 'READ_ONLY'
  | 'USER_EMAIL_ALREADY_EXISTS'
  | 'USER_NOT_FOUND'
  | 'USER_PHONE_ALREADY_EXISTS'
  | 'VALIDATION_ERROR'
  | 'VERSION_CONFLICT';

export class AdminUsersActionError extends Error {
  readonly code: AdminUsersActionErrorCode;
  readonly status: number;
  readonly kind: 'forbidden' | 'not_found' | 'validation' | 'conflict';

  constructor({
    code,
    message,
  }: {
    code: AdminUsersActionErrorCode;
    message: string;
  }) {
    super(message);
    this.name = 'AdminUsersActionError';
    this.code = code;
    this.status =
      code === 'FORBIDDEN_ROLE' || code === 'READ_ONLY' ? 403
        : code === 'USER_NOT_FOUND' ? 404
          : code === 'VALIDATION_ERROR' ? 400 : 409;
    this.kind =
      this.status === 403 ? 'forbidden'
        : this.status === 404 ? 'not_found'
          : this.status === 400 ? 'validation' : 'conflict';
  }
}

export interface MockAdminUsersPasswordFactory {
  createInitialPassword(): string;
  createResetPassword(userId: string): string;
}

/** Mock-only notifications used by the composed end-to-end demo scenario. */
export interface MockAdminUsersHooks {
  /** Synchronous so validation and commit cannot interleave with other commands. */
  deletion?: {
    getActor(): { id: string; role: UserRole } | null;
    getBlockers(userId: string): UserDeletionBlocker[];
    isProtectedUser(userId: string): boolean;
    onDelete(userId: string): void;
  };
  onUserChanged?: (
    user: AdminUserDetail,
    options?: { temporaryPassword?: string },
  ) => void | Promise<void>;
}

const defaultPasswordFactory: MockAdminUsersPasswordFactory = {
  createInitialPassword: createTemporaryPassword,
  createResetPassword,
};

export class MockAdminUsersService implements AdminUsersService {
  readonly capabilities = {
    deletion: false,
    activation: true,
    edit: true,
    reset_password: true,
    role: true,
    sessions: true,
  };
  readonly isReadOnly = false;
  private readonly delayMs: number;

  private readonly passwordFactory: MockAdminUsersPasswordFactory;

  private readonly hooks: MockAdminUsersHooks;

  private readonly users: MockAdminUserRecord[];

  private readonly revokedSessionIds = new Set<string>();
  private userSequence = 0;
  private readonly initialUsers: MockAdminUserRecord[];
  // Only historical identity/audit is retained; contacts and credentials are absent.
  private readonly deletedUsers = new Map<string, {
    id: string; fullName: string; role: AdminWorkerRole;
    activity: AdminUserActivityItem[]; deletedAt: string; deletedBy: string;
  }>();
  private readonly deletionReplays = new Map<string, {
    fingerprint: string; result: DeleteAdminUserResult;
  }>();

  reset() {
    this.users.splice(0, this.users.length, ...this.initialUsers.map(cloneRecord));
    this.deletedUsers.clear();
    this.deletionReplays.clear();
    this.revokedSessionIds.clear();
  }

  getDeletionAudit() {
    return [...this.deletedUsers.values()].map((user) => ({
      ...user, activity: cloneActivity(user.activity),
    }));
  }

  async deleteUser(
    userId: string,
    input: DeleteAdminUserInput,
  ): Promise<DeleteAdminUserResult> {
    await wait(this.delayMs);
    const deletion = this.hooks.deletion;
    const actor = deletion?.getActor();
    if (!deletion || !actor || actor.role !== 'admin' || actor.id === userId) {
      throw new AdminUsersActionError({
        code: 'FORBIDDEN_ROLE',
        message: 'Видаляти працівників може лише адміністратор. Видалення себе заборонено.',
      });
    }
    if (
      deletion.isProtectedUser(userId) ||
      this.users.some((user) => user.id === userId && user.role === 'admin')
    ) {
      throw new AdminUsersActionError({
        code: 'FORBIDDEN_ROLE',
        message: 'Видалення адміністраторів заборонено.',
      });
    }
    if (
      !input || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1 ||
      typeof input.idempotencyKey !== 'string' || !input.idempotencyKey.trim()
    ) {
      throw new AdminUsersActionError({
        code: 'VALIDATION_ERROR',
        message: 'Оновіть дані працівника перед видаленням.',
      });
    }
    const key = JSON.stringify([actor.id, input.idempotencyKey]);
    const fingerprint = JSON.stringify([userId, input.expectedVersion]);
    const replay = this.deletionReplays.get(key);
    if (replay) {
      if (replay.fingerprint !== fingerprint) {
        throw new AdminUsersActionError({
          code: 'IDEMPOTENCY_KEY_REUSED',
          message: 'Ключ запиту вже використано для іншої дії.',
        });
      }
      return { ...replay.result };
    }
    const user = this.requireWorker(userId);
    if (user.version !== input.expectedVersion) {
      throw new AdminUsersActionError({
        code: 'VERSION_CONFLICT',
        message: 'Дані користувача вже змінено. Оновіть сторінку.',
      });
    }
    const blockers = new Set(deletion.getBlockers(userId));
    if (user.activeShift) blockers.add('active_shift');
    if (blockers.size) {
      const labels: Record<UserDeletionBlocker, string> = {
        active_shift: 'активна зміна',
        assigned_vehicle: 'закріплений автомобіль',
        unfinished_work: 'незавершені призначення або рейси',
      };
      const reasons = [...blockers].map((item) => labels[item]).join(', ');
      throw new AdminUsersActionError({
        code: 'USER_DELETION_BLOCKED',
        message: `Видалення неможливе: ${reasons}. Спочатку завершіть роботу або переназначте ресурси.`,
      });
    }

    // No await between validation and the complete scenario commit.
    const result = { userId, deletedAt: new Date().toISOString() };
    deletion.onDelete(userId);
    this.deletedUsers.set(userId, {
      id: userId,
      fullName: user.fullName,
      role: user.role as AdminWorkerRole,
      activity: cloneActivity(user.activity),
      deletedAt: result.deletedAt,
      deletedBy: actor.id,
    });
    this.users.splice(this.users.indexOf(user), 1);
    this.revokedSessionIds.delete(`session-${userId}-mobile`);
    this.deletionReplays.set(key, { fingerprint, result });
    return { ...result };
  }

  constructor({
    delayMs = MOCK_DELAY_MS,
    hooks = {},
    passwordFactory = defaultPasswordFactory,
    users = mockAdminUsers,
  }: {
    delayMs?: number;
    hooks?: MockAdminUsersHooks;
    passwordFactory?: MockAdminUsersPasswordFactory;
    users?: readonly AdminUserListItem[];
  } = {}) {
    this.delayMs = delayMs;
    this.hooks = hooks;
    this.capabilities.deletion = !!hooks.deletion;
    this.passwordFactory = passwordFactory;
    this.users = users.map((user) =>
      'activity' in user && 'activeShift' in user
        ? cloneRecord(user as MockAdminUserRecord)
        : createRecord(user),
    ).map((user) => ({ ...user, version: user.version ?? 1 }));
    this.initialUsers = this.users.map(cloneRecord);
  }

  async listUsers(
    _query?: Partial<AdminUsersReadQuery>,
  ): Promise<AdminUserListItem[]> {
    await wait(this.delayMs);
    return this.users.map(cloneAdminUser);
  }

  async listLogistDrivers(): Promise<AdminUserListItem[]> {
    await wait(this.delayMs);
    return this.users
      .filter((user) => user.role === 'driver')
      .map(cloneAdminUser);
  }

  async getUserById(userId: string): Promise<AdminUserDetail | null> {
    await wait(this.delayMs);
    const user = this.findWorker(userId);
    return user ? createDetail(user) : null;
  }

  async createUser(
    input: CreateAdminUserInput,
  ): Promise<CreateAdminUserResult> {
    await wait(this.delayMs);

    if (!isAdminWorkerRole(input.role)) {
      throw new AdminUsersActionError({
        code: 'FORBIDDEN_ROLE',
        message: 'Цю роль не можна створити з мобільної адмінки.',
      });
    }

    const normalized = validateAdminUserDataInput(input);

    if (
      normalized.errors.fullName ||
      normalized.errors.phone ||
      normalized.errors.email ||
      normalized.errors.contactRequired
    ) {
      throw new AdminUsersActionError({
        code: 'VALIDATION_ERROR',
        message: 'Перевірте дані користувача.',
      });
    }

    const phoneOwner = normalized.phone
      ? this.users.find(
          (candidate) =>
            normalizeAdminUserPhone(candidate.phone) === normalized.phone,
        )
      : null;

    if (phoneOwner) {
      throw new AdminUsersActionError({
        code: 'USER_PHONE_ALREADY_EXISTS',
        message: 'Користувач із таким номером уже існує.',
      });
    }

    const emailOwner = normalized.email
      ? this.users.find(
          (candidate) =>
            normalizeAdminUserEmail(candidate.email) === normalized.email,
        )
      : null;

    if (emailOwner) {
      throw new AdminUsersActionError({
        code: 'USER_EMAIL_ALREADY_EXISTS',
        message: 'Користувач із таким email уже існує.',
      });
    }

    const user: MockAdminUserRecord = {
      activeShift: null,
      activity: [],
      avatarUrl: null,
      email: normalized.email,
      fullName: normalized.fullName,
      id: `admin-worker-${input.role}-${Date.now().toString(36)}-${
        ++this.userSequence
      }`,
      mustChangePassword: true,
      phone: normalized.phone,
      role: input.role,
      status: 'password_change_required',
      version: 1,
    };

    addActivity(user, 'Користувача створено адміністратором', 'success');
    this.users.push(user);

    const temporaryPassword = this.passwordFactory.createInitialPassword();
    const detail = createDetail(user);
    await this.notifyUserChanged(detail, { temporaryPassword });
    return { temporaryPassword, user: detail };
  }

  async resetPassword(userId: string): Promise<ResetPasswordResult> {
    await wait(this.delayMs);
    const user = this.requireWorker(userId);
    user.version = (user.version ?? 1) + 1;
    user.mustChangePassword = true;
    user.status = 'password_change_required';
    addActivity(user, 'Пароль було скинуто адміністратором', 'warning');

    const temporaryPassword = this.passwordFactory.createResetPassword(userId);
    const detail = createDetail(user);
    await this.notifyUserChanged(detail, { temporaryPassword });
    return { temporaryPassword, user: detail };
  }

  async updateUserRole(
    userId: string,
    role: AdminWorkerRole,
  ): Promise<AdminUserDetail> {
    await wait(this.delayMs);
    const user = this.requireWorker(userId);

    if (user.role !== role) {
      user.version = (user.version ?? 1) + 1;
      user.role = role;
      addActivity(user, `Роль змінено на «${adminUserRoleLabels[role]}»`, 'info');
    }

    const detail = createDetail(user);
    await this.notifyUserChanged(detail);
    return detail;
  }

  async updateUserData(
    userId: string,
    input: UpdateAdminUserDataInput,
  ): Promise<AdminUserDetail> {
    await wait(this.delayMs);
    const user = this.requireWorker(userId);
    const normalized = validateAdminUserDataInput(input);

    if (
      normalized.errors.fullName ||
      normalized.errors.phone ||
      normalized.errors.email ||
      normalized.errors.contactRequired
    ) {
      throw new AdminUsersActionError({
        code: 'VALIDATION_ERROR',
        message: 'Перевірте дані користувача.',
      });
    }

    if (
      typeof user.version === 'number' &&
      typeof input.expectedVersion === 'number' &&
      user.version !== input.expectedVersion
    ) {
      throw new AdminUsersActionError({
        code: 'VERSION_CONFLICT',
        message:
          'Дані користувача вже змінено. Оновіть сторінку та повторіть спробу.',
      });
    }

    const phoneOwner = normalized.phone
      ? this.users.find(
          (candidate) =>
            candidate.id !== userId &&
            normalizeAdminUserPhone(candidate.phone) === normalized.phone,
        )
      : null;

    if (phoneOwner) {
      throw new AdminUsersActionError({
        code: 'USER_PHONE_ALREADY_EXISTS',
        message: 'Користувач із таким номером уже існує.',
      });
    }

    const emailOwner = normalized.email
      ? this.users.find(
          (candidate) =>
            candidate.id !== userId &&
            normalizeAdminUserEmail(candidate.email) === normalized.email,
        )
      : null;

    if (emailOwner) {
      throw new AdminUsersActionError({
        code: 'USER_EMAIL_ALREADY_EXISTS',
        message: 'Користувач із таким email уже існує.',
      });
    }

    const contactChanged =
      normalizeAdminUserPhone(user.phone) !== normalized.phone ||
      normalizeAdminUserEmail(user.email) !== normalized.email;

    user.fullName = normalized.fullName;
    user.phone = normalized.phone;
    user.email = normalized.email;

    if (typeof user.version === 'number') {
      user.version += 1;
    }

    addActivity(user, 'Дані користувача оновлено', 'info');

    if (contactChanged) {
      // Backend-ready behavior: production API should revoke active auth
      // sessions of the edited user after login identifiers change. The mobile
      // UI must not manually clear tokens that belong to another user.
    }

    const detail = createDetail(user);
    await this.notifyUserChanged(detail);
    return detail;
  }

  async deactivateUser(userId: string): Promise<AdminUserDetail> {
    await wait(this.delayMs);
    const user = this.requireWorker(userId);

    if (user.role === 'driver' && user.activeShift) {
      throw new AdminUsersActionError({
        code: 'ACTIVE_SHIFT_CONFLICT',
        message:
          'Спочатку завершіть активну зміну водія окремою дією, а потім деактивуйте користувача.',
      });
    }

    user.version = (user.version ?? 1) + 1;
    user.status = 'inactive';
    user.activeShift = null;
    addActivity(user, 'Користувача деактивовано', 'danger');

    const detail = createDetail(user);
    await this.notifyUserChanged(detail);
    return detail;
  }

  async activateUser(userId: string): Promise<AdminUserDetail> {
    await wait(this.delayMs);
    const user = this.requireWorker(userId);
    user.version = (user.version ?? 1) + 1;
    user.status = 'offline';
    user.activeShift = null;
    addActivity(user, 'Користувача активовано', 'success');

    const detail = createDetail(user);
    await this.notifyUserChanged(detail);
    return detail;
  }

  async listUserSessions(userId: string): Promise<AdminUserSession[]> {
    await wait(this.delayMs);
    const user = this.requireWorker(userId);
    const sessionId = `session-${user.id}-mobile`;
    if (getAccountStatus(user) === 'inactive') {
      return [];
    }
    return [
      {
        deviceLabel: 'Мобільний пристрій',
        expiresAtLabel: 'Через 30 днів',
        id: sessionId,
        lastUsedAtLabel: 'Щойно',
        status: this.revokedSessionIds.has(sessionId) ? 'revoked' : 'active',
      },
    ];
  }

  async revokeUserSession(userId: string, sessionId: string): Promise<number> {
    await wait(this.delayMs);
    this.requireWorker(userId);
    this.revokedSessionIds.add(sessionId);
    return 1;
  }

  async revokeAllUserSessions(userId: string): Promise<number> {
    await wait(this.delayMs);
    const user = this.requireWorker(userId);
    this.revokedSessionIds.add(`session-${user.id}-mobile`);
    return 1;
  }

  /**
   * Called by the shared mock scenario when a driver starts or ends a shift.
   * The public admin DTO remains the single presentation source for the
   * People tab, while DriverService owns the shift command itself.
   */
  synchronizeDriverShift(
    userId: string,
    shift: AdminUserActiveShift | null,
  ) {
    const user = this.findWorker(userId);
    if (!user || user.role !== 'driver' || user.status === 'inactive') {
      return null;
    }

    user.version = (user.version ?? 1) + 1;
    user.activeShift = cloneActiveShift(shift);
    user.status = shift ? 'on_shift' : 'offline';
    return createDetail(user);
  }

  private async notifyUserChanged(
    user: AdminUserDetail,
    options?: { temporaryPassword?: string },
  ) {
    await this.hooks.onUserChanged?.(user, options);
  }

  private findWorker(userId: string) {
    return this.users.find(
      (user) => user.id === userId && isAdminWorkerRole(user.role),
    );
  }

  private requireWorker(userId: string) {
    const user = this.findWorker(userId);
    if (!user) {
      throw new AdminUsersActionError({
        code: 'USER_NOT_FOUND',
        message: 'Користувача не знайдено.',
      });
    }

    return user;
  }
}

export const isAdminWorkerRole = (
  role: UserRole,
): role is AdminWorkerRole => WORKER_ROLES.has(role);

export const selectAdminWorkers = (
  users: readonly AdminUserListItem[],
): AdminUserListItem[] =>
  users.filter((user) => isAdminWorkerRole(user.role)).map(cloneAdminUser);

const normalizeSearchValue = (value: string) =>
  value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('uk-UA');

const compactSearchValue = (value: string) =>
  normalizeSearchValue(value).replace(/\s+/g, '');

export const getAdminUserInitials = (fullName: string) => {
  const initials = fullName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.at(0) ?? '')
    .join('')
    .toLocaleUpperCase('uk-UA');

  return initials || 'PF';
};

export const filterAdminUsers = ({
  query,
  role,
  status,
  users,
}: AdminUsersFilterInput): AdminUserListItem[] => {
  const visibleUsers = selectAdminWorkers(users);
  const normalizedQuery = normalizeSearchValue(query);
  const compactQuery = compactSearchValue(query);

  return visibleUsers.filter((user) => {
    if (role !== 'all' && user.role !== role) {
      return false;
    }

    if (
      status === 'active' &&
      user.status !== 'offline' &&
      user.status !== 'online' &&
      user.status !== 'on_shift' &&
      user.status !== 'password_change_required'
    ) {
      return false;
    }

    if (status === 'inactive' && user.status !== 'inactive') {
      return false;
    }

    if (
      status === 'password_change_required' &&
      user.status !== 'password_change_required'
    ) {
      return false;
    }

    if (!normalizedQuery) {
      return true;
    }

    const searchableValues = [
      user.fullName,
      user.phone ?? '',
      user.email ?? '',
    ];

    return searchableValues.some((value) => {
      const normalizedValue = normalizeSearchValue(value);
      const compactValue = compactSearchValue(value);
      return (
        normalizedValue.includes(normalizedQuery) ||
        compactValue.includes(compactQuery)
      );
    });
  });
};

export const mockAdminUsersService = new MockAdminUsersService();
