import type {
  AdminUser,
  AuthUser,
  BreakdownReason,
  DriverShift,
  DriverTrip,
  UrgentRejectionReason,
} from '@project-fleet/shared';

import type {
  AdminUsersPage,
  AdminUsersQuery,
  AdminUsersService,
  CreateAdminUserInput,
  CreateAdminUserResult,
  ResetPasswordResult,
  UpdateAdminUserInput,
  UserStatusChangeResult,
} from './admin-users.ts';
import type {
  AuthService,
  CompleteFirstLoginInput,
  LoginInput,
  LoginResult,
  LogoutAllResult,
  LogoutInput,
  LogoutResult,
} from './auth.ts';
import type {
  DriverBootstrapState,
  DriverService,
} from './driver.ts';
import { ApiError } from './errors.ts';
import type { SessionStorage } from './session.ts';

export interface HttpServicesConfig {
  baseUrl: string;
  timeoutMs: number;
}

const contractPendingError = (
  service: string,
  operation: string,
  config: HttpServicesConfig,
) =>
  new ApiError({
    kind: 'configuration',
    code: 'HTTP_CONTRACT_NOT_CONNECTED',
    message:
      'HTTP-адаптер буде підключено після затвердження машинного OpenAPI-контракту.',
    details: {
      service,
      operation,
      baseUrl: config.baseUrl,
      timeoutMs: config.timeoutMs,
    },
  });

/**
 * HTTP composition target for Auth. Its public surface is stable now; endpoint
 * mapping deliberately stays gated until the backend OpenAPI schemas are final.
 */
export class HttpAuthService implements AuthService {
  private readonly config: HttpServicesConfig;

  private readonly sessionStorage: SessionStorage;

  constructor(config: HttpServicesConfig, sessionStorage: SessionStorage) {
    this.config = config;
    this.sessionStorage = sessionStorage;
  }

  login(_input: LoginInput): Promise<LoginResult> {
    return this.pending('login');
  }

  completeFirstLogin(_input: CompleteFirstLoginInput): Promise<AuthUser> {
    return this.pending('completeFirstLogin');
  }

  async restoreSession(): Promise<AuthUser | null> {
    if (!(await this.sessionStorage.load())) {
      return null;
    }

    return this.pending('restoreSession');
  }

  refresh(): Promise<AuthUser> {
    return this.pending('refresh');
  }

  getMe(): Promise<AuthUser> {
    return this.pending('getMe');
  }

  logout(_input: LogoutInput): Promise<LogoutResult> {
    return this.pending('logout');
  }

  logoutAll(): Promise<LogoutAllResult> {
    return this.pending('logoutAll');
  }

  private pending<TResult>(operation: string): Promise<TResult> {
    return Promise.reject(contractPendingError('AuthService', operation, this.config));
  }
}

/** HTTP composition target for the driver flow; see HttpAuthService. */
export class HttpDriverService implements DriverService {
  private readonly config: HttpServicesConfig;

  constructor(config: HttpServicesConfig) {
    this.config = config;
  }

  getBootstrapState(): Promise<DriverBootstrapState> {
    return this.pending('getBootstrapState');
  }

  startShift(_vehicleId: string): Promise<DriverShift> {
    return this.pending('startShift');
  }

  endShift(_shiftId: string): Promise<DriverShift> {
    return this.pending('endShift');
  }

  acceptUrgentTrip(_tripId: string): Promise<DriverTrip> {
    return this.pending('acceptUrgentTrip');
  }

  rejectUrgentTrip(
    _tripId: string,
    _reason: UrgentRejectionReason,
    _comment?: string,
  ): Promise<DriverTrip> {
    return this.pending('rejectUrgentTrip');
  }

  advanceTrip(_tripId: string): Promise<DriverTrip> {
    return this.pending('advanceTrip');
  }

  reportBreakdown(
    _shiftId: string,
    _reason: BreakdownReason,
    _comment?: string,
  ): Promise<DriverShift> {
    return this.pending('reportBreakdown');
  }

  private pending<TResult>(operation: string): Promise<TResult> {
    return Promise.reject(
      contractPendingError('DriverService', operation, this.config),
    );
  }
}

/** HTTP composition target for administrator user management. */
export class HttpAdminUsersService implements AdminUsersService {
  private readonly config: HttpServicesConfig;

  constructor(config: HttpServicesConfig) {
    this.config = config;
  }

  list(_query?: AdminUsersQuery): Promise<AdminUsersPage> {
    return this.pending('list');
  }

  get(_userId: string): Promise<AdminUser> {
    return this.pending('get');
  }

  create(_input: CreateAdminUserInput): Promise<CreateAdminUserResult> {
    return this.pending('create');
  }

  update(_userId: string, _input: UpdateAdminUserInput): Promise<AdminUser> {
    return this.pending('update');
  }

  activate(_userId: string): Promise<UserStatusChangeResult> {
    return this.pending('activate');
  }

  deactivate(_userId: string): Promise<UserStatusChangeResult> {
    return this.pending('deactivate');
  }

  resetPassword(_userId: string): Promise<ResetPasswordResult> {
    return this.pending('resetPassword');
  }

  private pending<TResult>(operation: string): Promise<TResult> {
    return Promise.reject(
      contractPendingError('AdminUsersService', operation, this.config),
    );
  }
}
