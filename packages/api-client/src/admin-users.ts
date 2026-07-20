import type { AdminUser, UserRole } from '@project-fleet/shared';

export interface AdminUsersQuery {
  search?: string;
  role?: UserRole;
  isActive?: boolean;
  mustChangePassword?: boolean;
  cursor?: string;
  limit?: number;
}

export interface AdminUsersPage {
  users: AdminUser[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface CreateAdminUserInput {
  fullName: string;
  role: UserRole;
  phone: string | null;
  email: string | null;
}

export interface UpdateAdminUserInput extends CreateAdminUserInput {
  expectedVersion: number;
}

export interface InitialCredentials {
  login: string;
  temporaryPassword: string;
  expiresAt: string;
}

export interface CreateAdminUserResult {
  user: AdminUser;
  initialCredentials: InitialCredentials;
}

export interface ResetPasswordResult {
  userId: string;
  temporaryPassword: string;
  expiresAt: string;
  sessionsRevoked: number;
}

export interface UserStatusChangeResult {
  user: AdminUser;
  sessionsRevoked: number;
  activeShiftId: string | null;
}

export interface AdminUsersService {
  list(query?: AdminUsersQuery): Promise<AdminUsersPage>;
  get(userId: string): Promise<AdminUser>;
  create(input: CreateAdminUserInput): Promise<CreateAdminUserResult>;
  update(userId: string, input: UpdateAdminUserInput): Promise<AdminUser>;
  activate(userId: string): Promise<UserStatusChangeResult>;
  deactivate(userId: string): Promise<UserStatusChangeResult>;
  resetPassword(userId: string): Promise<ResetPasswordResult>;
}
