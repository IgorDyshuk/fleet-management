import {
  ApiError,
  type AdminUsersPage,
  type AdminUsersQuery,
  type AdminUsersService,
  type CreateAdminUserInput,
  type CreateAdminUserResult,
  type ResetPasswordResult,
  type UpdateAdminUserInput,
  type UserStatusChangeResult,
} from '@project-fleet/api-client';
import type { AdminUser } from '@project-fleet/shared';

import { MockUsersStore } from './MockUsersStore';

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;
const TEMPORARY_PASSWORD_LIFETIME_MS = 7 * 24 * 60 * 60 * 1_000;

const createError = (
  kind: 'not_found' | 'conflict' | 'validation',
  code: string,
  message: string,
) =>
  new ApiError({
    kind,
    code,
    message,
    status: kind === 'not_found' ? 404 : kind === 'conflict' ? 409 : 400,
  });

const normalizeOptional = (value: string | null): string | null => {
  const normalized = value?.trim() ?? '';
  return normalized || null;
};

export class MockAdminUsersService implements AdminUsersService {
  private temporaryPasswordSequence = 0;

  private readonly users: MockUsersStore;

  constructor(users: MockUsersStore) {
    this.users = users;
  }

  async list(query: AdminUsersQuery = {}): Promise<AdminUsersPage> {
    const search = query.search?.trim().toLocaleLowerCase() ?? '';
    const filteredUsers = this.users
      .list()
      .filter((user) => !query.role || user.role === query.role)
      .filter(
        (user) =>
          query.isActive === undefined || user.isActive === query.isActive,
      )
      .filter(
        (user) =>
          query.mustChangePassword === undefined ||
          user.mustChangePassword === query.mustChangePassword,
      )
      .filter(
        (user) =>
          !search ||
          [user.fullName, user.phone, user.email]
            .filter((value): value is string => Boolean(value))
            .some((value) => value.toLocaleLowerCase().includes(search)),
      )
      .sort((left, right) => left.fullName.localeCompare(right.fullName, 'uk'));

    const offset = this.readCursor(query.cursor);
    const limit = Math.min(Math.max(query.limit ?? DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
    const nextOffset = offset + limit;
    const hasMore = nextOffset < filteredUsers.length;

    return {
      users: filteredUsers.slice(offset, nextOffset),
      nextCursor: hasMore ? String(nextOffset) : null,
      hasMore,
    };
  }

  async get(userId: string): Promise<AdminUser> {
    return this.requireUser(userId);
  }

  async create(input: CreateAdminUserInput): Promise<CreateAdminUserResult> {
    const normalizedInput = this.validateInput(input);
    this.ensureUniqueContacts(normalizedInput.phone, normalizedInput.email);

    const now = new Date().toISOString();
    const temporaryPassword = this.createTemporaryPassword();
    const user = this.users.create(
      {
        ...normalizedInput,
        isActive: true,
        lastVehicleId: null,
        mustChangePassword: true,
        lockedUntil: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
      temporaryPassword,
    );

    return {
      user,
      initialCredentials: {
        login: user.phone ?? user.email ?? '',
        temporaryPassword,
        expiresAt: this.createTemporaryPasswordExpiry(),
      },
    };
  }

  async update(
    userId: string,
    input: UpdateAdminUserInput,
  ): Promise<AdminUser> {
    const user = this.requireUser(userId);
    if (user.version !== input.expectedVersion) {
      throw createError(
        'conflict',
        'VERSION_CONFLICT',
        'Користувача вже змінено. Оновіть дані та повторіть дію.',
      );
    }

    const normalizedInput = this.validateInput(input);
    this.ensureUniqueContacts(normalizedInput.phone, normalizedInput.email, userId);
    if (
      user.role === 'admin' &&
      normalizedInput.role !== 'admin' &&
      user.isActive &&
      this.users.countActiveAdmins() === 1
    ) {
      throw this.lastAdminError();
    }

    return this.users.replace({
      ...user,
      ...normalizedInput,
      version: user.version + 1,
      updatedAt: new Date().toISOString(),
    });
  }

  async activate(userId: string): Promise<UserStatusChangeResult> {
    const user = this.requireUser(userId);
    const updatedUser = user.isActive
      ? user
      : this.users.replace({
          ...user,
          isActive: true,
          version: user.version + 1,
          updatedAt: new Date().toISOString(),
        });

    return { user: updatedUser, sessionsRevoked: 0, activeShiftId: null };
  }

  async deactivate(userId: string): Promise<UserStatusChangeResult> {
    const user = this.requireUser(userId);
    if (
      user.role === 'admin' &&
      user.isActive &&
      this.users.countActiveAdmins() === 1
    ) {
      throw this.lastAdminError();
    }

    const updatedUser = user.isActive
      ? this.users.replace({
          ...user,
          isActive: false,
          version: user.version + 1,
          updatedAt: new Date().toISOString(),
        })
      : user;

    return {
      user: updatedUser,
      sessionsRevoked: user.isActive ? 1 : 0,
      activeShiftId: null,
    };
  }

  async resetPassword(userId: string): Promise<ResetPasswordResult> {
    const user = this.requireUser(userId);
    const temporaryPassword = this.createTemporaryPassword();
    this.users.setPassword(user.id, temporaryPassword);
    this.users.replace({
      ...user,
      mustChangePassword: true,
      version: user.version + 1,
      updatedAt: new Date().toISOString(),
    });

    return {
      userId,
      temporaryPassword,
      expiresAt: this.createTemporaryPasswordExpiry(),
      sessionsRevoked: 1,
    };
  }

  private requireUser(userId: string): AdminUser {
    const user = this.users.get(userId);
    if (!user) {
      throw createError('not_found', 'USER_NOT_FOUND', 'Користувача не знайдено.');
    }
    return user;
  }

  private validateInput(input: CreateAdminUserInput): CreateAdminUserInput {
    const fullName = input.fullName.trim();
    const phone = normalizeOptional(input.phone);
    const email = normalizeOptional(input.email)?.toLocaleLowerCase() ?? null;
    if (!fullName) {
      throw createError('validation', 'FULL_NAME_REQUIRED', 'Вкажіть ім’я користувача.');
    }
    if (!phone && !email) {
      throw createError(
        'validation',
        'LOGIN_IDENTIFIER_REQUIRED',
        'Вкажіть телефон або email.',
      );
    }
    return { fullName, role: input.role, phone, email };
  }

  private ensureUniqueContacts(
    phone: string | null,
    email: string | null,
    exceptUserId?: string,
  ) {
    const existingUsers = this.users.list().filter((user) => user.id !== exceptUserId);
    if (phone && existingUsers.some((user) => user.phone === phone)) {
      throw createError('conflict', 'PHONE_ALREADY_IN_USE', 'Цей телефон уже використовується.');
    }
    if (email && existingUsers.some((user) => user.email === email)) {
      throw createError('conflict', 'EMAIL_ALREADY_IN_USE', 'Цей email уже використовується.');
    }
  }

  private readCursor(cursor: string | undefined): number {
    if (!cursor) {
      return 0;
    }
    const parsedCursor = Number.parseInt(cursor, 10);
    return Number.isSafeInteger(parsedCursor) && parsedCursor >= 0 ? parsedCursor : 0;
  }

  private createTemporaryPassword(): string {
    this.temporaryPasswordSequence += 1;
    return `MockFleet-${String(this.temporaryPasswordSequence).padStart(4, '0')}!`;
  }

  private createTemporaryPasswordExpiry(): string {
    return new Date(Date.now() + TEMPORARY_PASSWORD_LIFETIME_MS).toISOString();
  }

  private lastAdminError() {
    return createError(
      'conflict',
      'LAST_ACTIVE_ADMIN',
      'Не можна заблокувати або змінити роль останнього активного адміністратора.',
    );
  }
}
