import type {
  AdminUser,
  AuthSessionUser,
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
  CompleteAdminProfileInput,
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
import type {
  FirstLoginChallengeStorage,
  SessionStorage,
  StoredSession,
} from './session.ts';
import type { AccessTokenProvider, ApiTransport } from './transport.ts';

export interface HttpServicesConfig {
  baseUrl: string;
  timeoutMs: number;
  /** Injectable clock for deterministic expiration checks in Auth tests. */
  now?: () => number;
  /** Injectable source for idempotency keys in mutation contract tests. */
  createIdempotencyKey?: () => string;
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

type HttpAuthSessionStorage = SessionStorage &
  FirstLoginChallengeStorage &
  AccessTokenProvider;

const isApiTransport = (value: unknown): value is ApiTransport =>
  typeof value === 'object' &&
  value !== null &&
  'request' in value &&
  typeof value.request === 'function';

type HttpAuthUser = AuthUser;

interface AuthenticatedLoginResponse {
  authenticationStatus: 'AUTHENTICATED';
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
  refreshTokenExpiresAt: string;
  registeredDeviceId: string;
}

interface PasswordChangeRequiredResponse {
  authenticationStatus: 'PASSWORD_CHANGE_REQUIRED';
  passwordChangeToken: string;
  expiresAt: string;
}

interface RefreshSessionResponse {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
  refreshTokenExpiresAt: string;
}

const apiV1AuthLoginPath = '/api/v1/auth/login';
const apiV1CompleteFirstLoginPath = '/api/v1/auth/complete-first-login';
const apiV1AuthRefreshPath = '/api/v1/auth/refresh';
const apiV1AuthLogoutPath = '/api/v1/auth/logout';
const apiV1AuthLogoutAllPath = '/api/v1/auth/logout-all';
const apiV1MePath = '/api/v1/me';
const apiV1CompleteProfilePath = '/api/v1/me/complete-profile';
const accessTokenRefreshSkewMs = 60_000;

const createDefaultIdempotencyKey = () =>
  `mobile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const requiredString = (value: Record<string, unknown>, key: string) => {
  const candidate = value[key];
  if (typeof candidate !== 'string' || candidate.length === 0) {
    throw invalidResponse(`${key} is missing or invalid.`);
  }
  return candidate;
};

const nullableString = (value: Record<string, unknown>, key: string) => {
  const candidate = value[key];
  if (candidate === undefined || candidate === null) {
    return null;
  }
  if (typeof candidate !== 'string') {
    throw invalidResponse(`${key} is invalid.`);
  }
  return candidate;
};

const requiredNullableString = (value: Record<string, unknown>, key: string) => {
  if (!(key in value)) {
    throw invalidResponse(`${key} is missing.`);
  }
  return nullableString(value, key);
};

const requiredInteger = (value: Record<string, unknown>, key: string) => {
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

const invalidResponse = (reason: string) =>
  new ApiError({
    kind: 'invalid_response',
    code: 'AUTH_RESPONSE_INVALID',
    message: 'The server returned an invalid authentication response.',
    details: { reason },
  });

const readAuthUser = (value: unknown): HttpAuthUser => {
  if (!isRecord(value)) {
    throw invalidResponse('user is missing or invalid.');
  }

  const role = requiredString(value, 'role');
  if (
    role !== 'admin' &&
    role !== 'driver' &&
    role !== 'logist' &&
    role !== 'dispatcher'
  ) {
    throw invalidResponse('user.role is unsupported.');
  }

  const isActive = value.isActive;
  if (typeof isActive !== 'boolean') {
    throw invalidResponse('user.isActive is invalid.');
  }
  const mustChangePassword = value.mustChangePassword;
  if (typeof mustChangePassword !== 'boolean') {
    throw invalidResponse('user.mustChangePassword is invalid.');
  }
  const profileCompleted = value.profileCompleted;
  if (typeof profileCompleted !== 'boolean') {
    throw invalidResponse('user.profileCompleted is invalid.');
  }

  return {
    id: requiredString(value, 'id'),
    role,
    firstName: requiredNullableString(value, 'firstName'),
    lastName: requiredNullableString(value, 'lastName'),
    phone: requiredNullableString(value, 'phone'),
    email: requiredNullableString(value, 'email'),
    isActive,
    mustChangePassword,
    profileCompleted,
    version: requiredInteger(value, 'version'),
  };
};

/**
 * The authenticated login response is followed immediately by GET /me, which
 * is the authoritative source for the complete mobile user profile. Some
 * deployed backend versions return a deliberately compact user preview from
 * login, so only validate the identity fields present in that response here.
 */
const validateLoginUserPreview = (value: unknown) => {
  if (!isRecord(value)) {
    throw invalidResponse('user is missing or invalid.');
  }

  requiredString(value, 'id');
  const role = requiredString(value, 'role');
  if (
    role !== 'admin' &&
    role !== 'driver' &&
    role !== 'logist' &&
    role !== 'dispatcher'
  ) {
    throw invalidResponse('user.role is unsupported.');
  }
  if (typeof value.isActive !== 'boolean') {
    // Some backend deployments deliberately return a compact user preview
    // from Auth endpoints. The authoritative profile is read from /me only
    // after an authenticated session exists.
    if (value.isActive !== undefined) {
      throw invalidResponse('user.isActive is invalid.');
    }
  }
};

const validateDevice = (value: unknown) => {
  if (!isRecord(value)) {
    throw invalidResponse('device is missing or invalid.');
  }

  requiredString(value, 'id');
  requiredString(value, 'installationId');
  const platform = requiredString(value, 'platform');
  if (platform !== 'ios' && platform !== 'android' && platform !== 'web') {
    throw invalidResponse('device.platform is invalid.');
  }
  nullableString(value, 'appVersion');
  nullableString(value, 'buildNumber');
};

const readAuthenticatedLogin = (value: Record<string, unknown>) => {
  validateDevice(value.device);
  const device = value.device as Record<string, unknown>;
  const response: AuthenticatedLoginResponse = {
    authenticationStatus: 'AUTHENTICATED',
    accessToken: requiredString(value, 'accessToken'),
    refreshToken: requiredString(value, 'refreshToken'),
    accessTokenExpiresAt: requiredString(value, 'accessTokenExpiresAt'),
    refreshTokenExpiresAt: requiredString(value, 'refreshTokenExpiresAt'),
    registeredDeviceId: requiredString(device, 'id'),
  };
  validateLoginUserPreview(value.user);
  return response;
};

const readPasswordChangeRequired = (value: Record<string, unknown>) => {
  const response: PasswordChangeRequiredResponse = {
    authenticationStatus: 'PASSWORD_CHANGE_REQUIRED',
    passwordChangeToken: requiredString(value, 'passwordChangeToken'),
    expiresAt: requiredString(value, 'expiresAt'),
  };
  return response;
};

const readLoginResponse = (
  value: unknown,
): AuthenticatedLoginResponse | PasswordChangeRequiredResponse => {
  if (!isRecord(value)) {
    throw invalidResponse('login response is missing or invalid.');
  }

  const authenticationStatus = requiredString(value, 'authenticationStatus');
  if (authenticationStatus === 'AUTHENTICATED') {
    return readAuthenticatedLogin(value);
  }
  if (authenticationStatus === 'PASSWORD_CHANGE_REQUIRED') {
    return readPasswordChangeRequired(value);
  }

  throw invalidResponse('authenticationStatus is unsupported.');
};

const createStoredSession = (
  response: AuthenticatedLoginResponse,
): StoredSession => ({
  accessToken: response.accessToken,
  refreshToken: response.refreshToken,
  accessTokenExpiresAt: response.accessTokenExpiresAt,
  refreshTokenExpiresAt: response.refreshTokenExpiresAt,
  registeredDeviceId: response.registeredDeviceId,
});

const readRefreshSession = (value: unknown): RefreshSessionResponse => {
  if (!isRecord(value)) {
    throw invalidResponse('refresh response is missing or invalid.');
  }

  return {
    accessToken: requiredString(value, 'accessToken'),
    refreshToken: requiredString(value, 'refreshToken'),
    accessTokenExpiresAt: requiredString(value, 'accessTokenExpiresAt'),
    refreshTokenExpiresAt: requiredString(value, 'refreshTokenExpiresAt'),
  };
};

const createStoredSessionFromRefresh = (
  response: RefreshSessionResponse,
  registeredDeviceId: string | undefined,
): StoredSession => ({ ...response, registeredDeviceId });

const accessTokenNeedsRefresh = (session: StoredSession, now = Date.now()) => {
  const expiresAt = Date.parse(session.accessTokenExpiresAt);
  return !Number.isFinite(expiresAt) || expiresAt <= now + accessTokenRefreshSkewMs;
};

const sessionUnavailableError = () =>
  new ApiError({
    kind: 'unauthorized',
    code: 'AUTH_SESSION_NOT_FOUND',
    message: 'There is no active authentication session.',
    status: 401,
  });

const sessionInvalidatedError = () =>
  new ApiError({
    kind: 'unauthorized',
    code: 'AUTH_SESSION_INVALIDATED',
    message: 'The authentication session was invalidated.',
    status: 401,
  });

const inactiveUserError = () =>
  new ApiError({
    kind: 'forbidden',
    code: 'USER_INACTIVE',
    message: 'The account is inactive.',
    status: 403,
  });

const inconsistentSessionError = () =>
  new ApiError({
    kind: 'invalid_response',
    code: 'AUTH_RESPONSE_INVALID',
    message: 'The server returned an inconsistent authentication response.',
  });

const assertUsableAuthenticatedUser = (user: AuthSessionUser) => {
  if (!user.isActive) {
    throw inactiveUserError();
  }
  if (user.mustChangePassword) {
    throw inconsistentSessionError();
  }
  return user;
};

const invalidatesStoredSession = (error: unknown) =>
  error instanceof ApiError &&
  (error.kind === 'unauthorized' ||
    (error.kind === 'forbidden' && error.code === 'USER_INACTIVE'));

const readLogoutResult = (value: unknown): LogoutResult => {
  if (!isRecord(value) || value.loggedOut !== true) {
    throw invalidResponse('logout response is missing or invalid.');
  }
  if (typeof value.activeShiftPreserved !== 'boolean') {
    throw invalidResponse('logout response.activeShiftPreserved is invalid.');
  }

  return {
    loggedOut: true,
    activeShiftPreserved: value.activeShiftPreserved,
    activeShiftId: nullableString(value, 'activeShiftId'),
  };
};

const readLogoutAllResult = (value: unknown): LogoutAllResult => {
  if (!isRecord(value) || value.loggedOut !== true) {
    throw invalidResponse('logout-all response is missing or invalid.');
  }
  const sessionsRevoked = value.sessionsRevoked;
  if (
    typeof sessionsRevoked !== 'number' ||
    !Number.isInteger(sessionsRevoked) ||
    sessionsRevoked < 0
  ) {
    throw invalidResponse('logout-all response.sessionsRevoked is invalid.');
  }

  return {
    loggedOut: true,
    sessionsRevoked,
  };
};

const readCompleteProfileResult = (value: unknown): AuthUser => {
  if (!isRecord(value) || !isRecord(value.user)) {
    throw invalidResponse('complete-profile response is missing user.');
  }
  if (value.bootstrapLoginDisabled !== true) {
    throw invalidResponse(
      'complete-profile response.bootstrapLoginDisabled is invalid.',
    );
  }

  return readAuthUser(value.user);
};

const assertLoginDevice = (input: LoginInput) => {
  if (
    input.device.platform !== 'ios' &&
    input.device.platform !== 'android' &&
    input.device.platform !== 'web'
  ) {
    throw new ApiError({
      kind: 'configuration',
      code: 'DEVICE_PLATFORM_UNSUPPORTED',
      message: 'Authentication is supported only on iOS, Android and web.',
    });
  }
};

/** Maps the approved Auth HTTP contract without exposing credentials to UI. */
export class HttpAuthService implements AuthService {
  /** Foreground /me monitoring; the mobile provider also checks on resume. */
  readonly accessPollingIntervalMs = 15_000;

  private deletedSessionError: ApiError | null = null;

  private readonly transport: ApiTransport;

  private readonly sessionStorage: HttpAuthSessionStorage;

  private readonly config: HttpServicesConfig;

  private readonly now: () => number;

  private refreshInFlight: Promise<AuthSessionUser> | null = null;

  private logoutInFlight: Promise<LogoutResult> | null = null;

  private logoutAllInFlight: Promise<LogoutAllResult> | null = null;

  /**
   * Every local logout invalidates prior asynchronous auth work. A refresh
   * that completes afterwards must never write a new session back to storage.
   */
  private sessionEpoch = 0;

  constructor(config: HttpServicesConfig, sessionStorage: SessionStorage);
  constructor(
    transport: ApiTransport,
    sessionStorage: HttpAuthSessionStorage,
    config: HttpServicesConfig,
  );
  constructor(
    transportOrConfig: ApiTransport | HttpServicesConfig,
    sessionStorage: SessionStorage,
    config?: HttpServicesConfig,
  ) {
    if (isApiTransport(transportOrConfig) && config) {
      this.transport = transportOrConfig;
      this.sessionStorage = sessionStorage as HttpAuthSessionStorage;
      this.config = config;
      this.now = config.now ?? Date.now;
      return;
    }

    const legacyConfig = transportOrConfig as HttpServicesConfig;
    this.config = legacyConfig;
    this.now = legacyConfig.now ?? Date.now;
    this.sessionStorage = sessionStorage as HttpAuthSessionStorage;
    this.transport = {
      request: () =>
        Promise.reject(
          contractPendingError('AuthService', 'login', legacyConfig),
        ),
    };
  }

  async login(input: LoginInput): Promise<LoginResult> {
    assertLoginDevice(input);
    this.sessionEpoch += 1;
    this.deletedSessionError = null;
    const login = input.login.trim();
    const response = readLoginResponse(
      await this.transport.request<unknown>({
        method: 'POST',
        path: apiV1AuthLoginPath,
        body: {
          login,
          password: input.password,
          device: input.device,
        },
      }),
    );

    if (response.authenticationStatus === 'PASSWORD_CHANGE_REQUIRED') {
      await this.sessionStorage.clear();
      await this.sessionStorage.saveFirstLoginChallenge({
        passwordChangeToken: response.passwordChangeToken,
        passwordChangeTokenExpiresAt: response.expiresAt,
      });
      return {
        status: 'password_change_required',
        user: null,
        login,
        expiresAt: response.expiresAt,
        passwordChangeFlow: 'available',
      };
    }

    try {
      await this.sessionStorage.clearFirstLoginChallenge();
      await this.sessionStorage.save(createStoredSession(response));
      const user = await this.getMe();

      return { status: 'authenticated', user: assertUsableAuthenticatedUser(user) };
    } catch (error) {
      await this.clearFailedLoginSession();
      throw error;
    }
  }

  async completeFirstLogin(
    input: CompleteFirstLoginInput,
  ): Promise<AuthSessionUser> {
    const challenge = await this.sessionStorage.loadFirstLoginChallenge();
    if (!challenge) {
      throw new ApiError({
        kind: 'unauthorized',
        code: 'PASSWORD_CHANGE_TOKEN_INVALID',
        message: 'The password-change session is no longer available.',
        status: 401,
      });
    }

    let completionEndpointSucceeded = false;
    let firstLoginCompleted = false;
    try {
      const rawResponse = await this.transport.request<unknown>({
        method: 'POST',
        path: apiV1CompleteFirstLoginPath,
        body: {
          passwordChangeToken: challenge.passwordChangeToken,
          newPassword: input.newPassword,
          device: input.device,
        },
      });
      completionEndpointSucceeded = true;
      const response = readLoginResponse(rawResponse);

      if (response.authenticationStatus !== 'AUTHENTICATED') {
        throw invalidResponse(
          'complete-first-login did not return an authenticated session.',
        );
      }

      firstLoginCompleted = true;
      try {
        await this.sessionStorage.save(createStoredSession(response));
      } catch (error) {
        await this.clearCompletedFirstLoginState();
        throw this.reauthenticationRequired(error);
      }

      let user: AuthSessionUser;
      try {
        user = await this.getMe();
        assertUsableAuthenticatedUser(user);
      } catch (error) {
        await this.clearCompletedFirstLoginState();
        throw this.reauthenticationRequired(error);
      }

      // A failed cleanup must not hide an already valid authenticated session.
      // The orphaned one-time token cannot enter React state and is cleared on
      // the next successful login as an additional safeguard.
      try {
        await this.sessionStorage.clearFirstLoginChallenge();
      } catch {
        // Intentionally ignored: the normal session is authoritative now.
      }

      return user;
    } catch (error) {
      if (firstLoginCompleted) {
        throw error;
      }

      if (completionEndpointSucceeded) {
        await this.clearCompletedFirstLoginState();
        throw this.reauthenticationRequired(error);
      }

      if (
        error instanceof ApiError &&
        (error.code === 'PASSWORD_CHANGE_TOKEN_EXPIRED' ||
          error.code === 'PASSWORD_CHANGE_TOKEN_INVALID' ||
          error.code === 'USER_DELETED' ||
          error.code === 'USER_INACTIVE')
      ) {
        await this.clearFirstLoginChallengeSafely();
      }
      throw error;
    }
  }

  async cancelFirstLogin(): Promise<void> {
    await this.sessionStorage.clearFirstLoginChallenge();
  }

  async restoreSession(): Promise<AuthSessionUser | null> {
    const sessionEpoch = this.sessionEpoch;
    const session = await this.sessionStorage.load();
    if (!session) {
      return null;
    }

    try {
      const user = accessTokenNeedsRefresh(session, this.now())
        ? await this.refreshSession()
        : await this.getMe();
      if (!this.isCurrentSessionEpoch(sessionEpoch)) {
        return null;
      }
      return assertUsableAuthenticatedUser(user);
    } catch (error) {
      if (invalidatesStoredSession(error)) {
        if (this.isCurrentSessionEpoch(sessionEpoch)) await this.clearSessionSafely();
        if (error instanceof ApiError && error.code === 'USER_DELETED') throw error;
        return null;
      }
      throw error;
    }
  }

  refresh(): Promise<AuthSessionUser> {
    return this.refreshSession();
  }

  /**
   * Allows a composition layer to refresh a near-expiry token before a
   * protected business request. The access token itself never leaves this
   * service or the session storage implementation.
   */
  async ensureFreshAccessToken(): Promise<void> {
    const session = await this.sessionStorage.load();
    if (!session) {
      throw sessionUnavailableError();
    }

    if (accessTokenNeedsRefresh(session, this.now())) {
      await this.refreshSession();
    }
  }

  async getMe(): Promise<AuthSessionUser> {
    const epoch = this.sessionEpoch;
    try {
      const response = await this.transport.request<unknown>({
        method: 'GET',
        path: apiV1MePath,
        authenticated: true,
      });
      return readAuthUser(response);
    } catch (error) {
      if (this.isCurrentSessionEpoch(epoch) && error instanceof ApiError && error.code === 'USER_DELETED') {
        this.deletedSessionError = error;
      }
      throw error;
    }
  }

  async checkAccess(): Promise<void> {
    const epoch = this.sessionEpoch;
    try {
      if (this.deletedSessionError) throw this.deletedSessionError;
      await this.ensureFreshAccessToken();
      await this.getMe();
    } catch (error) {
      if (this.isCurrentSessionEpoch(epoch) && error instanceof ApiError && error.code === 'USER_DELETED') {
        this.deletedSessionError = error;
        await this.clearLocalSession();
      }
      throw error;
    }
  }

  async clearLocalSession(): Promise<void> {
    await this.clearSessionAfterConfirmedLogout();
  }

  logout(input: LogoutInput): Promise<LogoutResult> {
    if (!this.logoutInFlight) {
      this.logoutInFlight = this.performLogout(input).finally(() => {
        this.logoutInFlight = null;
      });
    }
    return this.logoutInFlight;
  }

  logoutAll(): Promise<LogoutAllResult> {
    if (!this.logoutAllInFlight) {
      this.logoutAllInFlight = this.performLogoutAll().finally(() => {
        this.logoutAllInFlight = null;
      });
    }
    return this.logoutAllInFlight;
  }

  async completeProfile(input: CompleteAdminProfileInput): Promise<AuthUser> {
    const sessionEpoch = this.sessionEpoch;
    try {
      const response = readCompleteProfileResult(
        await this.transport.request<unknown>({
          method: 'POST',
          path: apiV1CompleteProfilePath,
          authenticated: true,
          idempotencyKey:
            this.config.createIdempotencyKey?.() ?? createDefaultIdempotencyKey(),
          body: input,
        }),
      );
      return assertUsableAuthenticatedUser(response) as AuthUser;
    } catch (error) {
      if (invalidatesStoredSession(error) && this.isCurrentSessionEpoch(sessionEpoch)) {
        if (error instanceof ApiError && error.code === 'USER_DELETED') this.deletedSessionError = error;
        await this.clearSessionSafely();
      }
      throw error;
    }
  }

  private refreshSession(): Promise<AuthSessionUser> {
    if (!this.refreshInFlight) {
      this.refreshInFlight = this.refreshStoredSession().finally(() => {
        this.refreshInFlight = null;
      });
    }
    return this.refreshInFlight;
  }

  private async refreshStoredSession(): Promise<AuthSessionUser> {
    const sessionEpoch = this.sessionEpoch;
    const session = await this.sessionStorage.load();
    if (!session) {
      throw sessionUnavailableError();
    }

    try {
      const response = readRefreshSession(
        await this.transport.request<unknown>({
          method: 'POST',
          path: apiV1AuthRefreshPath,
          // Refresh deliberately does not use the access token: the whole
          // purpose of this endpoint is to recover after it has expired.
          body: { refreshToken: session.refreshToken },
        }),
      );
      if (!this.isCurrentSessionEpoch(sessionEpoch)) {
        throw sessionInvalidatedError();
      }
      await this.sessionStorage.save(
        createStoredSessionFromRefresh(response, session.registeredDeviceId),
      );
      const user = assertUsableAuthenticatedUser(await this.getMe());
      if (!this.isCurrentSessionEpoch(sessionEpoch)) {
        throw sessionInvalidatedError();
      }
      return user;
    } catch (error) {
      if (invalidatesStoredSession(error) && this.isCurrentSessionEpoch(sessionEpoch)) {
        if (error instanceof ApiError && error.code === 'USER_DELETED') this.deletedSessionError = error;
        await this.clearSessionSafely();
      }
      throw error;
    }
  }

  private async performLogout(input: LogoutInput): Promise<LogoutResult> {
    const session = await this.sessionStorage.load();
    if (!session) {
      throw sessionUnavailableError();
    }

    try {
      if (accessTokenNeedsRefresh(session, this.now())) {
        await this.refreshSession();
      }

      const result = readLogoutResult(
        await this.transport.request<unknown>({
          method: 'POST',
          path: apiV1AuthLogoutPath,
          authenticated: true,
          body: {
            activeShiftHandling: input.activeShiftHandling,
            ...(input.expectedActiveShiftId === undefined
              ? {}
              : { expectedActiveShiftId: input.expectedActiveShiftId }),
          },
        }),
      );

      await this.clearSessionAfterConfirmedLogout();
      return result;
    } catch (error) {
      if (invalidatesStoredSession(error)) {
        await this.clearSessionAfterConfirmedLogout();
      }
      throw error;
    }
  }

  private async performLogoutAll(): Promise<LogoutAllResult> {
    const session = await this.sessionStorage.load();
    if (!session) {
      throw sessionUnavailableError();
    }

    try {
      if (accessTokenNeedsRefresh(session, this.now())) {
        await this.refreshSession();
      }

      const result = readLogoutAllResult(
        await this.transport.request<unknown>({
          method: 'POST',
          path: apiV1AuthLogoutAllPath,
          authenticated: true,
        }),
      );
      await this.clearSessionAfterConfirmedLogout();
      return result;
    } catch (error) {
      if (invalidatesStoredSession(error)) {
        await this.clearSessionAfterConfirmedLogout();
      }
      throw error;
    }
  }

  private isCurrentSessionEpoch(epoch: number) {
    return epoch === this.sessionEpoch;
  }

  private async clearSessionAfterConfirmedLogout() {
    this.sessionEpoch += 1;
    try {
      await this.sessionStorage.clear();
    } catch (cause) {
      try {
        await this.sessionStorage.clear();
      } catch {
        // The caller still enters signed_out: no component can reuse the
        // possibly stale local credentials while a later bootstrap retries.
      }
      throw new ApiError({
        kind: 'unknown',
        code: 'AUTH_SESSION_CLEANUP_FAILED',
        message: 'Authentication session cleanup failed.',
        cause,
      });
    }
  }

  private async clearFailedLoginSession() {
    try {
      await this.sessionStorage.clear();
    } catch (error) {
      throw new ApiError({
        kind: 'unknown',
        code: 'AUTH_SESSION_CLEANUP_FAILED',
        message: 'Authentication session cleanup failed.',
        cause: error,
      });
    }
  }

  private async clearSessionSafely() {
    try {
      await this.sessionStorage.clear();
    } catch {
      // The authentication error remains more useful than a secondary storage
      // cleanup failure. The next successful sign-in overwrites this state.
    }
  }

  private async clearCompletedFirstLoginState() {
    try {
      await this.sessionStorage.clear();
    } catch {
      // The original completion failure is more actionable than cleanup.
    }
  }

  private async clearFirstLoginChallengeSafely() {
    try {
      await this.sessionStorage.clearFirstLoginChallenge();
    } catch {
      // A stale short-lived challenge is not exposed to the UI. A fresh login
      // clears it before storing any new credentials.
    }
  }

  private reauthenticationRequired(cause: unknown) {
    return new ApiError({
      kind: 'unknown',
      code: 'FIRST_LOGIN_REAUTHENTICATION_REQUIRED',
      message: 'The password was changed, but a new sign-in is required.',
      cause,
    });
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

  endShiftAndLogout(_shiftId: string): Promise<DriverShift> {
    return this.pending('endShiftAndLogout');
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

  reportUrgentTripVehicleProblem(
    _tripId: string,
    _reason: BreakdownReason,
    _comment?: string,
  ): Promise<DriverShift> {
    return this.pending('reportUrgentTripVehicleProblem');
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
