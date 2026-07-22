import {
  ApiError,
  type AuthService,
  type CompleteFirstLoginInput,
  type LoginInput,
  type LoginResult,
  type LogoutAllResult,
  type LogoutInput,
  type LogoutResult,
  type SessionStorage,
  type StoredSession,
} from '@project-fleet/api-client';
import type { AuthUser, UserRole } from '@project-fleet/shared';

interface MockAuthAccount {
  user: AuthUser;
  login: string;
  password: string;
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
      fullName: 'Олена Марченко',
      role: 'logist',
      isActive: true,
      lastVehicleId: null,
      mustChangePassword: false,
    },
    login: 'logist@project-fleet.local',
    password: 'LogistDemo2026!',
  },
  {
    user: {
      id: 'user-driver-1',
      fullName: 'Андрій Коваль',
      role: 'driver',
      isActive: true,
      lastVehicleId: 'vehicle-12',
      mustChangePassword: false,
    },
    login: 'driver@project-fleet.local',
    password: 'DriverDemo2026!',
  },
  {
    user: {
      id: 'user-admin-1',
      fullName: 'Ірина Бондаренко',
      role: 'admin',
      isActive: true,
      lastVehicleId: null,
      mustChangePassword: false,
    },
    login: 'admin@project-fleet.local',
    password: 'AdminDemo2026!',
  },
  {
    user: {
      id: 'user-dispatcher-1',
      fullName: 'Марія Кравченко',
      role: 'dispatcher',
      isActive: true,
      lastVehicleId: null,
      mustChangePassword: false,
    },
    login: 'dispatcher@project-fleet.local',
    password: 'DispatcherDemo2026!',
  },
  {
    user: {
      id: 'user-admin-first-login',
      fullName: 'Олексій Ткаченко',
      role: 'admin',
      isActive: true,
      lastVehicleId: null,
      mustChangePassword: true,
    },
    login: 'new-admin@project-fleet.local',
    password: 'Temporary2026!',
  },
];

export const mockDemoAccounts: readonly MockDemoAccount[] = createAccounts().map(
  ({ user, login, password }) => ({
    userId: user.id,
    fullName: user.fullName,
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
  private readonly accounts = createAccounts();

  private readonly sessionStorage: SessionStorage;

  private authenticatedUserId: string | null = null;

  private pendingPasswordUserId: string | null = null;

  private pendingPasswordExpiresAt: number | null = null;

  private sessionSequence = 0;

  private readonly now: () => number;

  constructor(sessionStorage: SessionStorage, now: () => number = Date.now) {
    this.sessionStorage = sessionStorage;
    this.now = now;
  }

  getAuthenticatedUserId() {
    return this.authenticatedUserId;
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
    await this.sessionStorage.save(this.createStoredSession(account.user.id));
    this.authenticatedUserId = account.user.id;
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

    if (input.newPassword.length < 12) {
      throw new ApiError({
        kind: 'validation',
        code: 'PASSWORD_POLICY_VIOLATION',
        message: 'Новий пароль має містити щонайменше 12 символів.',
        status: 400,
      });
    }

    account.password = input.newPassword;
    account.user.mustChangePassword = false;
    return this.establishSession(account);
  }

  async cancelFirstLogin(): Promise<void> {
    this.pendingPasswordUserId = null;
    this.pendingPasswordExpiresAt = null;
  }

  async restoreSession(): Promise<AuthUser | null> {
    const session = await this.sessionStorage.load();
    const userId = session ? getUserIdFromAccessToken(session.accessToken) : null;
    const account = userId ? this.getAccount(userId) : null;

    if (!account?.user.isActive) {
      await this.sessionStorage.clear();
      this.authenticatedUserId = null;
      return null;
    }

    this.authenticatedUserId = account.user.id;
    return cloneUser({ ...account.user, mustChangePassword: false });
  }

  async refresh(): Promise<AuthUser> {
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

  async getMe(): Promise<AuthUser> {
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
