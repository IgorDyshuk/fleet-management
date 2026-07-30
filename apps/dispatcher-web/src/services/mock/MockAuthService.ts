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
} from '@project-fleet/api-client';
import type { AuthUser } from '@project-fleet/shared';

import { MockUsersStore, toAuthUser } from './MockUsersStore';

const ACCESS_TOKEN_LIFETIME_MS = 60 * 60 * 1_000;
const REFRESH_TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1_000;
const PASSWORD_CHANGE_LIFETIME_MS = 15 * 60 * 1_000;

const authError = (
  code: string,
  message: string,
  kind: 'unauthorized' | 'forbidden' = 'unauthorized',
) =>
  new ApiError({
    kind,
    code,
    message,
    status: kind === 'unauthorized' ? 401 : 403,
  });

export class MockAuthService implements AuthService {
  private pendingPasswordChangeUserId: string | null = null;

  private currentUserId: string | null = null;

  private readonly users: MockUsersStore;

  private readonly sessionStorage: SessionStorage;

  constructor(
    users: MockUsersStore,
    sessionStorage: SessionStorage,
  ) {
    this.users = users;
    this.sessionStorage = sessionStorage;
  }

  async login(input: LoginInput): Promise<LoginResult> {
    const user = this.users.findByLogin(input.login);
    if (!user || !this.users.passwordMatches(user.id, input.password)) {
      throw authError('INVALID_CREDENTIALS', 'Неправильний логін або пароль.');
    }
    if (!user.isActive) {
      throw authError(
        'USER_INACTIVE',
        'Обліковий запис заблоковано.',
        'forbidden',
      );
    }

    if (user.mustChangePassword) {
      this.pendingPasswordChangeUserId = user.id;
      return {
        status: 'password_change_required',
        user: toAuthUser(user),
        login: input.login.trim(),
        expiresAt: new Date(Date.now() + PASSWORD_CHANGE_LIFETIME_MS).toISOString(),
      };
    }

    await this.createSession(user.id);
    return { status: 'authenticated', user: toAuthUser(user) };
  }

  async completeFirstLogin(
    input: CompleteFirstLoginInput,
  ): Promise<AuthUser> {
    if (!this.pendingPasswordChangeUserId) {
      throw authError(
        'PASSWORD_CHANGE_TOKEN_INVALID',
        'Сесію зміни пароля не знайдено.',
      );
    }

    const user = this.users.get(this.pendingPasswordChangeUserId);
    if (!user || !user.isActive) {
      this.pendingPasswordChangeUserId = null;
      throw authError('PASSWORD_CHANGE_TOKEN_INVALID', 'Сесію зміни пароля завершено.');
    }

    const updatedUser = this.users.replace({
      ...user,
      mustChangePassword: false,
      version: user.version + 1,
      updatedAt: new Date().toISOString(),
    });
    this.users.setPassword(updatedUser.id, input.newPassword);
    this.pendingPasswordChangeUserId = null;
    await this.createSession(updatedUser.id);
    return toAuthUser(updatedUser);
  }

  async completeProfile(input: CompleteAdminProfileInput): Promise<AuthUser> {
    const user = await this.requireCurrentUser();
    const firstName = input.firstName.trim();
    const lastName = input.lastName.trim();
    const phone = input.phone.trim();
    if (!firstName || !lastName || !phone) {
      throw new ApiError({
        kind: 'validation',
        code: 'PROFILE_REQUIRED_FIELDS_MISSING',
        message: 'Вкажіть ім’я, прізвище та номер телефону.',
        status: 400,
      });
    }

    const updatedUser = this.users.replace({
      ...user,
      fullName: `${firstName} ${lastName}`,
      phone,
      email: input.email?.trim() || null,
      version: user.version + 1,
      updatedAt: new Date().toISOString(),
    });
    return toAuthUser(updatedUser);
  }

  async cancelFirstLogin(): Promise<void> {
    this.pendingPasswordChangeUserId = null;
  }

  async restoreSession(): Promise<AuthUser | null> {
    const session = await this.sessionStorage.load();
    if (!session) {
      this.currentUserId = null;
      return null;
    }

    const userId = this.readUserId(session.accessToken);
    const user = userId ? this.users.get(userId) : null;
    if (!user || !user.isActive) {
      await this.sessionStorage.clear();
      this.currentUserId = null;
      return null;
    }

    this.currentUserId = user.id;
    return toAuthUser(user);
  }

  async refresh(): Promise<AuthUser> {
    const user = await this.requireCurrentUser();
    await this.createSession(user.id);
    return toAuthUser(user);
  }

  async getMe(): Promise<AuthUser> {
    return toAuthUser(await this.requireCurrentUser());
  }

  async clearLocalSession(): Promise<void> {
    await this.sessionStorage.clear();
    this.currentUserId = null;
    this.pendingPasswordChangeUserId = null;
  }

  async logout(input: LogoutInput): Promise<LogoutResult> {
    await this.sessionStorage.clear();
    this.currentUserId = null;
    this.pendingPasswordChangeUserId = null;

    return {
      loggedOut: true,
      activeShiftPreserved: input.activeShiftHandling === 'preserve',
      activeShiftId:
        input.activeShiftHandling === 'preserve'
          ? (input.expectedActiveShiftId ?? null)
          : null,
    };
  }

  async logoutAll(): Promise<LogoutAllResult> {
    const sessionsRevoked = (await this.sessionStorage.load()) ? 1 : 0;
    await this.sessionStorage.clear();
    this.currentUserId = null;
    this.pendingPasswordChangeUserId = null;
    return { loggedOut: true, sessionsRevoked };
  }

  private async createSession(userId: string): Promise<void> {
    const now = Date.now();
    await this.sessionStorage.save({
      accessToken: `mock-access:${userId}:${now}`,
      refreshToken: `mock-refresh:${userId}:${now}`,
      accessTokenExpiresAt: new Date(now + ACCESS_TOKEN_LIFETIME_MS).toISOString(),
      refreshTokenExpiresAt: new Date(now + REFRESH_TOKEN_LIFETIME_MS).toISOString(),
    });
    this.currentUserId = userId;
  }

  private readUserId(accessToken: string): string | null {
    const match = /^mock-access:([^:]+):\d+$/.exec(accessToken);
    return match?.[1] ?? null;
  }

  private async requireCurrentUser() {
    if (!this.currentUserId) {
      await this.restoreSession();
    }
    const user = this.currentUserId
      ? this.users.get(this.currentUserId)
      : null;
    if (!user) {
      throw authError('UNAUTHORIZED', 'Потрібно увійти в систему.');
    }
    if (!user.isActive) {
      await this.sessionStorage.clear();
      this.currentUserId = null;
      throw authError('USER_INACTIVE', 'Обліковий запис заблоковано.', 'forbidden');
    }
    return user;
  }
}
