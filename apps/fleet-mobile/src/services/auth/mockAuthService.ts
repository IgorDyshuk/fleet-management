import {
  ApiError,
  type AuthService,
  type CompleteAdminProfileInput,
  type CompleteFirstLoginInput,
  type LoginInput,
  type LoginResult,
  type LogoutAllResult,
  type LogoutInput,
  type LogoutResult,
  type SessionStorage,
  type StoredSession,
} from '@project-fleet/api-client';
import {
  getAuthUserDisplayName,
  type AuthSessionUser,
  type AuthUser,
  type UserRole,
} from '@project-fleet/shared';

interface MockAuthAccount {
  user: AuthUser;
  login: string;
  password: string;
}

/**
 * Internal mock-only bridge used by the composed demo scenario. It keeps the
 * identity that an administrator manages in sync with the credentials that a
 * worker later uses to sign in. It is intentionally not part of AuthService:
 * production services receive these changes from the backend.
 */
export interface MockManagedWorker {
  email: string | null;
  fullName: string;
  id: string;
  isActive: boolean;
  mustChangePassword: boolean;
  phone: string | null;
  role: Exclude<UserRole, 'admin'>;
  version: number;
}

export interface MockDemoAccount {
  userId: string;
  fullName: string;
  role: UserRole;
  login: string;
  password: string;
  mustChangePassword: boolean;
}

const MOCK_SESSION_DURATION_MS = 60 * 60 * 1_000;
const PASSWORD_CHANGE_DURATION_MS = 15 * 60 * 1_000;

const createAccounts = (): MockAuthAccount[] => [
  {
    user: {
      id: 'user-logist-1',
      role: 'logist',
      firstName: 'Олена',
      lastName: 'Марченко',
      phone: '+380671112201',
      email: 'logist@project-fleet.local',
      isActive: true,
      mustChangePassword: false,
      profileCompleted: true,
      version: 1,
    },
    login: '+380671112201',
    password: 'LogistDemo2026!',
  },
  {
    user: {
      id: 'user-driver-1',
      role: 'driver',
      firstName: 'Олег',
      lastName: 'Петренко',
      phone: '+380501234567',
      email: 'o.petrenko@fleet.ua',
      isActive: true,
      mustChangePassword: false,
      profileCompleted: true,
      version: 1,
    },
    login: '+380501234567',
    password: 'DriverDemo2026!',
  },
  {
    user: {
      id: 'user-admin-1',
      role: 'admin',
      firstName: 'Ірина',
      lastName: 'Бондаренко',
      phone: '+380671112203',
      email: 'admin@project-fleet.local',
      isActive: true,
      mustChangePassword: false,
      profileCompleted: true,
      version: 2,
    },
    login: '+380671112203',
    password: 'AdminDemo2026!',
  },
  {
    user: {
      id: 'user-dispatcher-1',
      role: 'dispatcher',
      firstName: 'Марія',
      lastName: 'Кравченко',
      phone: '+380671112204',
      email: null,
      isActive: true,
      mustChangePassword: false,
      profileCompleted: true,
      version: 1,
    },
    login: '+380671112204',
    password: 'DispatcherDemo2026!',
  },
  {
    user: {
      id: 'user-admin-first-login',
      role: 'admin',
      firstName: null,
      lastName: null,
      phone: null,
      email: null,
      isActive: true,
      mustChangePassword: true,
      profileCompleted: false,
      version: 1,
    },
    login: 'admin.fleet',
    password: 'Temporary2026!',
  },
];

export const mockDemoAccounts: readonly MockDemoAccount[] = createAccounts().map(
  ({ user, login, password }) => ({
    userId: user.id,
    fullName: getAuthUserDisplayName(user),
    role: user.role as MockDemoAccount['role'],
    login,
    password,
    mustChangePassword: user.mustChangePassword,
  }),
);

const cloneUser = (user: AuthUser): AuthUser => ({ ...user });

const getUserIdFromAccessToken = (accessToken: string) => {
  const match = /^mock-access:([^:]+):/.exec(accessToken);
  return match?.[1] ?? null;
};

export class MockAuthService implements AuthService {
  readonly accessPollingIntervalMs = 1_000;
  private accounts = createAccounts();
  private readonly deletedUserIds = new Set<string>();
  private accessGuard: ((userId: string) => Promise<void>) | null = null;

  setAccessGuard(guard: (userId: string) => Promise<void>) {
    this.accessGuard = guard;
  }

  getActor(userId: string | null) {
    const user = userId ? this.getAccount(userId)?.user : null;
    return user?.isActive ? { id: user.id, role: user.role } : null;
  }

  assertUserAccess(userId: string) {
    if (this.deletedUserIds.has(userId)) {
      throw new ApiError({
        kind: 'unauthorized', code: 'USER_DELETED', status: 401,
        message: 'Обліковий запис видалено адміністратором.',
      });
    }
  }

  deleteManagedWorker(userId: string) {
    this.deletedUserIds.add(userId);
    this.accounts = this.accounts.filter((account) => account.user.id !== userId);
  }

  async checkAccess(expectedUserId?: string) {
    const userId = expectedUserId ?? this.authenticatedUserId ?? this.pendingPasswordUserId;
    if (userId) await this.checkUserAccess(userId);
  }

  private async checkUserAccess(userId: string) {
    try {
      this.assertUserAccess(userId);
      await this.accessGuard?.(userId);
      this.assertUserAccess(userId);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'USER_DELETED') {
        this.deleteManagedWorker(userId);
        if (
          (!this.authenticatedUserId && !this.pendingPasswordUserId) ||
          this.authenticatedUserId === userId || this.pendingPasswordUserId === userId
        ) {
          await this.clearLocalSession();
        }
      }
      throw error;
    }
  }

  private readonly sessionStorage: SessionStorage;

  private authenticatedUserId: string | null = null;

  private pendingPasswordUserId: string | null = null;

  private pendingPasswordExpiresAt: number | null = null;

  private sessionSequence = 0;

  private readonly now: () => number;

  private onScenarioReset: (() => void | Promise<void>) | null = null;

  constructor(sessionStorage: SessionStorage, now: () => number = Date.now) {
    this.sessionStorage = sessionStorage;
    this.now = now;
  }

  getAuthenticatedUserId() {
    return this.authenticatedUserId;
  }

  setOnScenarioReset(handler: (() => void | Promise<void>) | null) {
    this.onScenarioReset = handler;
  }

  listDemoAccounts(): readonly MockDemoAccount[] {
    return this.accounts.map(({ user, login, password }) => ({
      userId: user.id,
      fullName: getAuthUserDisplayName(user),
      role: user.role,
      login,
      password,
      mustChangePassword: user.mustChangePassword,
    }));
  }

  /** Adds or updates a worker account after an administrator changes it. */
  synchronizeManagedWorker(
    worker: MockManagedWorker,
    temporaryPassword?: string,
  ) {
    this.assertUserAccess(worker.id);
    const account = this.getAccount(worker.id);
    const [firstName = '', ...lastNameParts] = worker.fullName.trim().split(/\s+/);
    const nextUser: AuthUser = {
      email: worker.email,
      firstName: firstName || null,
      id: worker.id,
      isActive: worker.isActive,
      lastName: lastNameParts.join(' ') || null,
      mustChangePassword: worker.mustChangePassword,
      phone: worker.phone,
      profileCompleted: true,
      role: worker.role,
      version: worker.version,
    };
    const login = worker.phone?.trim() || account?.login || worker.id;

    if (account) {
      account.user = nextUser;
      account.login = login;
      if (temporaryPassword) {
        account.password = temporaryPassword;
      }
      return;
    }

    this.accounts.push({
      user: nextUser,
      login,
      password: temporaryPassword ?? 'Temporary2026!',
    });
  }

  /** Development-only reset for replaying the bootstrap-admin scenario. */
  async resetDemoScenario(): Promise<void> {
    this.deletedUserIds.clear();
    this.accounts = createAccounts();
    this.authenticatedUserId = null;
    this.pendingPasswordUserId = null;
    this.pendingPasswordExpiresAt = null;
    this.sessionSequence = 0;
    await this.sessionStorage.clear();
    await this.onScenarioReset?.();
  }

  private getAccount(userId: string) {
    return this.accounts.find((account) => account.user.id === userId) ?? null;
  }

  private createStoredSession(userId: string): StoredSession {
    const sequence = ++this.sessionSequence;
    const expiresAt = new Date(
      this.now() + MOCK_SESSION_DURATION_MS,
    ).toISOString();

    return {
      accessToken: `mock-access:${userId}:${sequence}`,
      refreshToken: `mock-refresh:${userId}:${sequence}`,
      accessTokenExpiresAt: expiresAt,
      refreshTokenExpiresAt: null,
    };
  }

  private async establishSession(account: MockAuthAccount) {
    await this.checkUserAccess(account.user.id);
    await this.sessionStorage.save(this.createStoredSession(account.user.id));
    this.authenticatedUserId = account.user.id;
    await this.checkUserAccess(account.user.id);
    this.pendingPasswordUserId = null;
    this.pendingPasswordExpiresAt = null;
    return cloneUser({ ...account.user, mustChangePassword: false });
  }

  async login(input: LoginInput): Promise<LoginResult> {
    const normalizedLogin = input.login.trim().toLowerCase();
    const account = this.accounts.find(
      (candidate) => candidate.login.toLowerCase() === normalizedLogin,
    );

    if (!account || account.password !== input.password) {
      throw new ApiError({
        kind: 'unauthorized',
        code: 'INVALID_CREDENTIALS',
        message: 'Неправильний логін або пароль.',
        status: 401,
      });
    }

    await this.checkUserAccess(account.user.id);

    if (!account.user.isActive) {
      throw new ApiError({
        kind: 'forbidden',
        code: 'USER_INACTIVE',
        message: 'Обліковий запис деактивовано.',
        status: 403,
      });
    }

    if (account.user.mustChangePassword) {
      this.pendingPasswordUserId = account.user.id;
      this.pendingPasswordExpiresAt = this.now() + PASSWORD_CHANGE_DURATION_MS;
      return {
        status: 'password_change_required',
        user: cloneUser(account.user),
        login: input.login.trim(),
        expiresAt: new Date(this.pendingPasswordExpiresAt).toISOString(),
        passwordChangeFlow: 'available',
      };
    }

    return {
      status: 'authenticated',
      user: await this.establishSession(account),
    };
  }

  async completeFirstLogin(input: CompleteFirstLoginInput): Promise<AuthUser> {
    await this.checkAccess();
    if (
      this.pendingPasswordExpiresAt !== null &&
      this.now() >= this.pendingPasswordExpiresAt
    ) {
      this.pendingPasswordUserId = null;
      this.pendingPasswordExpiresAt = null;
      throw new ApiError({
        kind: 'unauthorized',
        code: 'PASSWORD_CHANGE_TOKEN_EXPIRED',
        message: 'Час для зміни пароля минув. Увійдіть ще раз.',
        status: 401,
      });
    }

    const account = this.pendingPasswordUserId
      ? this.getAccount(this.pendingPasswordUserId)
      : null;

    if (!account) {
      throw new ApiError({
        kind: 'unauthorized',
        code: 'PASSWORD_CHANGE_TOKEN_INVALID',
        message: 'Сесію зміни пароля не знайдено.',
        status: 401,
      });
    }

    if (input.newPassword.length < 8) {
      throw new ApiError({
        kind: 'validation',
        code: 'PASSWORD_POLICY_VIOLATION',
        message: 'Новий пароль має містити щонайменше 8 символів.',
        status: 400,
      });
    }

    account.password = input.newPassword;
    account.user.mustChangePassword = false;
    return this.establishSession(account);
  }

  async completeProfile(input: CompleteAdminProfileInput): Promise<AuthUser> {
    const account = this.authenticatedUserId
      ? this.getAccount(this.authenticatedUserId)
      : null;

    if (!account) {
      throw new ApiError({
        kind: 'unauthorized',
        code: 'SESSION_NOT_FOUND',
        message: 'Сесію не знайдено. Увійдіть повторно.',
        status: 401,
      });
    }

    if (account.user.role !== 'admin') {
      throw new ApiError({
        kind: 'forbidden',
        code: 'PROFILE_COMPLETION_NOT_AVAILABLE',
        message: 'Завершення профілю доступне лише адміністратору.',
        status: 403,
      });
    }

    const firstName = input.firstName.trim();
    const lastName = input.lastName.trim();
    const phone = input.phone.trim();
    const email = input.email?.trim() || null;
    if (!firstName || !lastName || !phone) {
      throw new ApiError({
        kind: 'validation',
        code: 'PROFILE_REQUIRED_FIELDS_MISSING',
        message: 'Вкажіть ім’я, прізвище та номер телефону.',
        status: 400,
      });
    }

    account.user = {
      ...account.user,
      firstName,
      lastName,
      phone,
      email,
      profileCompleted: true,
      version: account.user.version + 1,
    };

    // A bootstrap identifier is valid only until the administrator finishes
    // onboarding. Later sign-ins use the phone saved in the profile.
    account.login = phone;

    return cloneUser(account.user);
  }

  async cancelFirstLogin(): Promise<void> {
    this.pendingPasswordUserId = null;
    this.pendingPasswordExpiresAt = null;
  }

  async restoreSession(): Promise<AuthSessionUser | null> {
    const session = await this.sessionStorage.load();
    const userId = session ? getUserIdFromAccessToken(session.accessToken) : null;
    if (userId) await this.checkUserAccess(userId);
    const account = userId ? this.getAccount(userId) : null;

    if (!account?.user.isActive) {
      await this.sessionStorage.clear();
      this.authenticatedUserId = null;
      return null;
    }

    this.authenticatedUserId = account.user.id;
    return cloneUser({ ...account.user, mustChangePassword: false });
  }

  async refresh(): Promise<AuthSessionUser> {
    await this.checkAccess();
    const account = this.authenticatedUserId
      ? this.getAccount(this.authenticatedUserId)
      : null;
    if (!account) {
      throw new ApiError({
        kind: 'unauthorized',
        code: 'SESSION_NOT_FOUND',
        message: 'Сесію не знайдено. Увійдіть повторно.',
        status: 401,
      });
    }

    return this.establishSession(account);
  }

  async getMe(): Promise<AuthSessionUser> {
    const restoredUser = await this.restoreSession();
    if (!restoredUser) {
      throw new ApiError({
        kind: 'unauthorized',
        code: 'SESSION_NOT_FOUND',
        message: 'Сесію не знайдено. Увійдіть повторно.',
        status: 401,
      });
    }

    return restoredUser;
  }

  async clearLocalSession(): Promise<void> {
    await this.sessionStorage.clear();
    this.authenticatedUserId = null;
    this.pendingPasswordUserId = null;
    this.pendingPasswordExpiresAt = null;
  }

  async logout(input: LogoutInput): Promise<LogoutResult> {
    await this.sessionStorage.clear();
    this.authenticatedUserId = null;
    this.pendingPasswordUserId = null;
    this.pendingPasswordExpiresAt = null;

    return {
      loggedOut: true,
      activeShiftPreserved: input.activeShiftHandling === 'preserve',
      activeShiftId:
        input.activeShiftHandling === 'preserve'
          ? input.expectedActiveShiftId ?? null
          : null,
    };
  }

  async logoutAll(): Promise<LogoutAllResult> {
    await this.sessionStorage.clear();
    this.authenticatedUserId = null;
    this.pendingPasswordUserId = null;
    this.pendingPasswordExpiresAt = null;
    return { loggedOut: true, sessionsRevoked: 1 };
  }
}
