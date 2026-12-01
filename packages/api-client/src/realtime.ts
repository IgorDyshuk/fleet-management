import { io } from 'socket.io-client';
import { ApiError } from './errors.ts';
import type { AccessTokenProvider } from './transport.ts';
import type { FirstLoginChallenge, FirstLoginChallengeStorage, SessionStorage, StoredSession } from './session.ts';

export interface RealtimeResource { kind: string; id: string; version?: number }
export interface RealtimeBatch { resync: boolean; resources: readonly RealtimeResource[]; types: readonly string[] }
export type RealtimeStatus = 'stopped' | 'connecting' | 'connected' | 'disconnected' | 'unauthorized';
export interface EventSocket {
  auth: unknown;
  on(event: string, listener: (...args: any[]) => void): this;
  connect(): this;
  disconnect(): this;
  removeAllListeners(): this;
}
export type EventSocketFactory = (url: string, options: Record<string, unknown>) => EventSocket;
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const payload = (value: unknown) => record(value) && record(value.data) ? value.data : value;
export function parseResourceChange(value: unknown): { eventId: string; type: string; resources: RealtimeResource[] } | null {
  const data = payload(value);
  if (!record(data) || data.schemaVersion !== 1 || typeof data.eventId !== 'string' || !data.eventId || typeof data.type !== 'string') return null;
  const candidates = [...(record(data.resource) ? [data.resource] : []), ...(Array.isArray(data.resources) ? data.resources.slice(0, 100) : [])];
  const resources = new Map<string, RealtimeResource>();
  for (const candidate of candidates) {
    if (!record(candidate)) continue;
    const kind = candidate.kind ?? candidate.type;
    if (typeof kind !== 'string' || typeof candidate.id !== 'string' || !candidate.id) continue;
    const version = typeof candidate.version === 'number' && Number.isSafeInteger(candidate.version) && candidate.version > 0 ? candidate.version : undefined;
    const key = `${kind}:${candidate.id}`;
    const previous = resources.get(key);
    if (!previous || (version ?? 0) >= (previous.version ?? 0)) resources.set(key, { kind, id: candidate.id, version });
  }
  return resources.size ? { eventId: data.eventId, type: data.type, resources: [...resources.values()] } : null;
}

/** Emits no credential material; adapters keep Keychain/sessionStorage ownership. */
export class ObservableSessionStorage implements SessionStorage, FirstLoginChallengeStorage, AccessTokenProvider {
  private readonly inner: SessionStorage & FirstLoginChallengeStorage & AccessTokenProvider;
  private readonly listeners = new Set<() => void>();
  constructor(inner: SessionStorage & FirstLoginChallengeStorage & AccessTokenProvider) { this.inner = inner; }
  load() { return this.inner.load(); }
  async save(session: StoredSession) { await this.inner.save(session); for (const listener of this.listeners) listener(); }
  async clear() { await this.inner.clear(); for (const listener of this.listeners) listener(); }
  getAccessToken() { return this.inner.getAccessToken(); }
  loadFirstLoginChallenge() { return this.inner.loadFirstLoginChallenge(); }
  saveFirstLoginChallenge(value: FirstLoginChallenge) { return this.inner.saveFirstLoginChallenge(value); }
  clearFirstLoginChallenge() { return this.inner.clearFirstLoginChallenge(); }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
}

/** Socket is an invalidation signal. No business data or credentials enter events. */
export class RealtimeEventsClient {
  private status: RealtimeStatus = 'stopped';
  private readonly statusListeners = new Set<() => void>();
  private readonly listeners = new Set<(batch: RealtimeBatch) => void | Promise<void>>();
  private readonly authListeners = new Set<(error: ApiError) => void>();
  private socket: EventSocket | null = null;
  private active = false;
  private generation = 0;
  private unsubscribeToken: (() => void) | null = null;
  private token: string | null = null;
  private seen = new Set<string>();
  private versions = new Map<string, number>();
  private pending = new Map<string, RealtimeResource>();
  private types = new Set<string>();
  private fullResync = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private expiryTimer: ReturnType<typeof setTimeout> | null = null;
  private flushing = false;
  private failures = 0;
  private refreshing = false;
  private authRecoveryUsed = false;
  private readonly options: {
    origin: string; storage: ObservableSessionStorage;
    auth: { ensureFreshAccessToken(): Promise<void>; refresh(): Promise<unknown> };
    socketFactory?: EventSocketFactory; batchMs?: number;
  };
  constructor(options: RealtimeEventsClient['options']) { this.options = options; }
  getStatus = () => this.status;
  /** Connected may precede delivery of the batched ready/resync notification. */
  hasPendingResync = () => this.fullResync;
  subscribeStatus = (listener: () => void) => { this.statusListeners.add(listener); return () => { this.statusListeners.delete(listener); }; };
  subscribe = (listener: (batch: RealtimeBatch) => void | Promise<void>) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  subscribeAuthError = (listener: (error: ApiError) => void) => { this.authListeners.add(listener); return () => { this.authListeners.delete(listener); }; };
  remember(resource: RealtimeResource) {
    if (resource.version === undefined) return;
    const key = `${resource.kind}:${resource.id}`;
    this.versions.set(key, Math.max(this.versions.get(key) ?? 0, resource.version));
    if (this.versions.size > 5_000) this.versions.delete(this.versions.keys().next().value!);
  }
  private setStatus(status: RealtimeStatus) { this.status = status; for (const listener of this.statusListeners) listener(); }
  start() {
    if (this.active) return;
    this.active = true; this.generation++;
    this.unsubscribeToken = this.options.storage.subscribe(() => { void this.syncToken(); });
    void this.syncToken();
  }
  stop() {
    this.active = false; this.generation++;
    this.unsubscribeToken?.(); this.unsubscribeToken = null;
    this.closeSocket(); this.token = null;
    if (this.timer) clearTimeout(this.timer);
    if (this.expiryTimer) clearTimeout(this.expiryTimer);
    this.timer = null; this.expiryTimer = null;
    this.pending.clear(); this.types.clear(); this.fullResync = false;
    this.seen.clear(); this.versions.clear(); this.flushing = false;
    this.authRecoveryUsed = false; this.setStatus('stopped');
  }
  private closeSocket() { this.socket?.removeAllListeners(); this.socket?.disconnect(); this.socket = null; }
  private async syncToken() {
    const generation = this.generation;
    try {
      const session = await this.options.storage.load();
      if (!this.active || generation !== this.generation) return;
      if (!session) { this.closeSocket(); this.token = null; this.setStatus('stopped'); return; }
      if (this.expiryTimer) clearTimeout(this.expiryTimer);
      const delay = Date.parse(session.accessTokenExpiresAt) - Date.now() - 60_000;
      this.expiryTimer = setTimeout(() => { if (this.active) void this.recoverAuth('SESSION_EXPIRED'); }, Math.min(2_147_483_647, Math.max(1_000, delay)));
      if (this.token === session.accessToken && this.socket) return;
      this.token = session.accessToken;
      this.closeSocket(); this.setStatus('connecting');
      const socket = (this.options.socketFactory ?? ((url, options) => io(url, options) as unknown as EventSocket))(`${new URL(this.options.origin).origin}/events`, {
        transports: ['websocket'], autoConnect: false, forceNew: true,
        reconnection: true, reconnectionDelay: 1_000, reconnectionDelayMax: 15_000,
        auth: (callback: (value: { accessToken: string }) => void) => {
          void this.options.auth.ensureFreshAccessToken().then(() => this.options.storage.getAccessToken()).then((accessToken) => {
            if (this.active && this.socket === socket) callback({ accessToken: accessToken ?? '' });
          }).catch(() => { if (this.active && this.socket === socket) void this.recoverAuth('UNAUTHORIZED'); });
        },
      });
      this.socket = socket;
      socket.on('events.ready', (value: unknown) => {
        const data = payload(value);
        if (!this.active || this.socket !== socket || !record(data) || data.schemaVersion !== 1) return;
        this.authRecoveryUsed = false; this.setStatus('connected');
        this.fullResync = true; this.schedule();
      });
      socket.on('resource.changed', (value: unknown) => { if (this.active && this.socket === socket) this.receive(value); });
      socket.on('disconnect', (reason: string) => {
        if (!this.active || this.socket !== socket) return;
        this.setStatus('disconnected');
        if (reason === 'io server disconnect') this.scheduleReconnect(socket);
      });
      socket.on('connect_error', (error: unknown) => {
        if (!this.active || this.socket !== socket) return;
        const data = record(error) && record(error.data) ? error.data : null;
        if (data && typeof data.code === 'string' && ['UNAUTHORIZED', 'SESSION_EXPIRED', 'SESSION_REVOKED', 'USER_DELETED'].includes(data.code)) void this.recoverAuth(data.code);
        else this.setStatus('disconnected');
      });
      socket.on('auth.error', (value: unknown) => {
        const data = payload(value);
        if (this.active && this.socket === socket) void this.recoverAuth(record(data) && typeof data.code === 'string' ? data.code : 'UNAUTHORIZED');
      });
      socket.connect();
    } catch { if (this.active && generation === this.generation) this.setStatus('disconnected'); }
  }
  private scheduleReconnect(socket: EventSocket) {
    setTimeout(() => { if (this.active && this.socket === socket && this.status !== 'unauthorized') socket.connect(); }, 2_000);
  }
  private async recoverAuth(code: string) {
    if (!this.active || this.refreshing) return;
    if (code === 'SESSION_REVOKED' || code === 'USER_DELETED' || code === 'USER_INACTIVE' || this.authRecoveryUsed) {
      this.closeSocket(); this.setStatus('unauthorized');
      const error = new ApiError({ kind: 'unauthorized', code, message: 'Сесію завершено. Увійдіть знову.' });
      for (const listener of this.authListeners) listener(error);
      return;
    }
    this.authRecoveryUsed = true; this.refreshing = true;
    this.closeSocket(); this.token = null;
    try { await this.options.auth.refresh(); if (this.active) await this.syncToken(); }
    catch (error) {
      this.authRecoveryUsed = false;
      if (this.active && error instanceof ApiError && (error.kind === 'unauthorized' || error.code === 'USER_DELETED' || error.code === 'USER_INACTIVE')) {
        this.closeSocket(); this.setStatus('unauthorized');
        for (const listener of this.authListeners) listener(error);
      } else if (this.active) {
        this.setStatus('disconnected');
        if (this.expiryTimer) clearTimeout(this.expiryTimer);
        this.expiryTimer = setTimeout(() => { if (this.active) void this.recoverAuth('SESSION_EXPIRED'); }, 10_000);
      }
    } finally { this.refreshing = false; }
  }
  private receive(value: unknown) {
    const event = parseResourceChange(value);
    if (!event || this.seen.has(event.eventId)) return;
    this.seen.add(event.eventId);
    if (this.seen.size > 2_000) this.seen.delete(this.seen.values().next().value!);
    for (const resource of event.resources) {
      const key = `${resource.kind}:${resource.id}`;
      if (resource.version !== undefined && resource.version <= (this.versions.get(key) ?? 0)) continue;
      this.remember(resource); this.pending.set(key, resource); this.types.add(event.type);
    }
    if (this.pending.size) this.schedule();
  }
  private schedule(delay = this.options.batchMs ?? 200) {
    if (this.timer || this.flushing || !this.active || this.status !== 'connected') return;
    this.timer = setTimeout(() => { this.timer = null; void this.flush(); }, delay);
  }
  private async flush() {
    if (!this.active || this.status !== 'connected' || this.flushing) return;
    const generation = this.generation;
    const batch: RealtimeBatch = { resync: this.fullResync, resources: [...this.pending.values()], types: [...this.types] };
    this.fullResync = false; this.pending.clear(); this.types.clear(); this.flushing = true;
    let retryDelay: number | undefined;
    try {
      await Promise.all([...this.listeners].map((listener) => listener(batch)));
      this.failures = 0;
    } catch (error) {
      if (generation !== this.generation) return;
      this.fullResync ||= batch.resync;
      for (const resource of batch.resources) {
        const key = `${resource.kind}:${resource.id}`;
        if (!this.pending.has(key)) this.pending.set(key, resource);
      }
      for (const type of batch.types) this.types.add(type);
      retryDelay = Math.max(Math.min(30_000, 2_000 * 2 ** this.failures++), error instanceof ApiError ? error.retryAfterMs ?? 0 : 0);
    } finally {
      if (generation === this.generation) {
        this.flushing = false;
        if (this.fullResync || this.pending.size) this.schedule(retryDelay);
      }
    }
  }
}

/** Concurrent consumers of an event share a GET; commands are never coalesced. */
export class SingleFlightApiTransport {
  private readonly transport: import('./transport.ts').ApiTransport;
  private readonly pending = new Map<string, Promise<unknown>>();
  constructor(transport: import('./transport.ts').ApiTransport) { this.transport = transport; }
  clear() { this.pending.clear(); }
  request<T>(request: import('./transport.ts').ApiTransportRequest): Promise<T> {
    if (request.method !== 'GET' || request.signal) return this.transport.request<T>(request);
    const key = JSON.stringify([request.path, Object.entries(request.query ?? {}).sort(), request.responseMode, request.headers]);
    const pending = this.pending.get(key);
    if (pending) return pending as Promise<T>;
    const result = this.transport.request<T>(request).finally(() => { if (this.pending.get(key) === result) this.pending.delete(key); });
    this.pending.set(key, result); return result;
  }
}
