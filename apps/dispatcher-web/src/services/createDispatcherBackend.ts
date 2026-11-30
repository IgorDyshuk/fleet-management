import { ApiError, FetchApiTransport, HttpAuthService, ObservableSessionStorage, RealtimeEventsClient, SingleFlightApiTransport, type SessionStorage, type FirstLoginChallengeStorage, type AccessTokenProvider, type LoginResult } from '@project-fleet/api-client';
import type { AuthSessionUser } from '@project-fleet/shared';
import { HttpOrdersService } from '../../../fleet-mobile/src/services/orders/httpOrdersService.ts';
import { SessionAwareApiTransport } from '../../../fleet-mobile/src/services/api/sessionAwareTransport.ts';
import { normalizeUkrainianPhone, parseUkrainianPhoneInput } from '../../../fleet-mobile/src/components/ukrainianPhone.ts';
import { WebDeviceIdentity } from './device/WebDeviceIdentity.ts';
import { WebSessionStorage } from './session/WebSessionStorage.ts';
import type { RuntimeConfig } from '../config/runtime.ts';

export interface DispatcherSession {
  signIn(login: string, password: string): Promise<LoginResult>;
  completeFirstLogin(password: string): Promise<AuthSessionUser>;
  cancelFirstLogin(): Promise<void>;
  restore(): Promise<AuthSessionUser | null>;
  checkAccess(): Promise<AuthSessionUser>;
  signOut(): Promise<void>;
  subscribeInvalidation(listener: (error: unknown) => void): () => void;
}
const invalidatesSession = (error: unknown) => error instanceof ApiError
  && (error.kind === 'unauthorized' || error.code === 'USER_DELETED' || error.code === 'USER_INACTIVE');

export function createDispatcherBackend(config: RuntimeConfig, options: {
  storage?: SessionStorage & FirstLoginChallengeStorage & AccessTokenProvider;
  fetchImplementation?: typeof fetch;
  deviceIdentity?: { getDeviceInfo: WebDeviceIdentity['getDeviceInfo'] };
} = {}) {
  if (config.apiMode !== 'http' || !config.apiBaseUrl) throw new ApiError({ kind: 'configuration', code: 'HTTP_REQUIRED', message: 'Налаштуйте HTTP-з’єднання з backend.' });
  const storage = new ObservableSessionStorage(options.storage ?? new WebSessionStorage());
  const device = options.deviceIdentity ?? new WebDeviceIdentity();
  const listeners = new Set<(error: unknown) => void>();
  const httpConfig = { baseUrl: config.apiBaseUrl, timeoutMs: config.apiTimeoutMs };
  const fetchImplementation = options.fetchImplementation ?? globalThis.fetch.bind(globalThis);
  const raw = new FetchApiTransport({ ...httpConfig, tokenProvider: storage,
    fetchImplementation: (input, init) => {
      const headers = new Headers(init?.headers);
      if (new URL(String(input)).hostname.endsWith('.ngrok-free.dev')) headers.set('ngrok-skip-browser-warning', 'true');
      return fetchImplementation(input, { ...init, headers });
    },
  });
  const auth = new HttpAuthService(raw, storage, httpConfig);
  const authenticated = new SessionAwareApiTransport(raw, auth);
  let invalidating: Promise<void> | null = null;
  let sessionEpoch = 0;
  const invalidate = (error: unknown) => {
    if (!invalidating) {
      sessionEpoch += 1;
      invalidating = auth.clearLocalSession().finally(() => {
        for (const listener of listeners) listener(error);
        invalidating = null;
      });
    }
    return invalidating;
  };
  const guarded = async <T,>(operation: () => Promise<T>) => {
    const epoch = sessionEpoch;
    try {
      const value = await operation();
      if (epoch !== sessionEpoch) throw new ApiError({ kind: 'aborted', code: 'SESSION_CHANGED', message: 'Сесію змінено.' });
      return value;
    } catch (error) {
      if (epoch === sessionEpoch && invalidatesSession(error)) await invalidate(error);
      throw error;
    }
  };
  const requireDispatcher = async (user: AuthSessionUser) => {
    if (user.role !== 'dispatcher') {
      try { await auth.logout({ activeShiftHandling: 'none' }); } catch { /* Clear local access even if revocation fails. */ }
      await auth.clearLocalSession();
      throw new ApiError({ kind: 'forbidden', code: 'DISPATCHER_ONLY', message: 'Цей кабінет доступний лише диспетчеру.' });
    }
    return user;
  };
  const transport = new SingleFlightApiTransport({ request: (request) => guarded(() => authenticated.request(request)) });
  storage.subscribe(() => transport.clear());
  const realtime = new RealtimeEventsClient({ origin: config.apiBaseUrl, storage, auth });
  realtime.subscribeAuthError((error) => { void invalidate(error); });
  const session: DispatcherSession = {
    async signIn(login, password) {
      sessionEpoch += 1;
      const parsed = parseUkrainianPhoneInput(login);
      const result = await auth.login({ login: parsed.isValid ? normalizeUkrainianPhone(login)! : login.trim(), password, device: await device.getDeviceInfo() });
      if (result.status === 'authenticated') await requireDispatcher(result.user);
      return result;
    },
    completeFirstLogin: async (password) => requireDispatcher(await auth.completeFirstLogin({ newPassword: password, device: await device.getDeviceInfo() })),
    cancelFirstLogin: () => auth.cancelFirstLogin(),
    restore: async () => { const user = await auth.restoreSession(); return user ? requireDispatcher(user) : null; },
    checkAccess: () => guarded(async () => { await auth.ensureFreshAccessToken(); return requireDispatcher(await auth.getMe()); }),
    signOut: async () => { sessionEpoch += 1; await guarded(() => auth.logout({ activeShiftHandling: 'none' })); },
    subscribeInvalidation: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
  return { session, orders: new HttpOrdersService(transport), realtime };
}
export interface DispatcherBackend {
  realtime?: RealtimeEventsClient;
  session: DispatcherSession;
  orders: Pick<HttpOrdersService, 'listOperationalOrders' | 'listTerminalOrdersPage' | 'getOrder' | 'listOrderHistoryPage' | 'listOperationTypes' | 'createOrder' | 'updateOrder'>;
}
