import { ApiError, type FirstLoginChallenge, type FirstLoginChallengeStorage, type SessionStorage, type StoredSession, type AccessTokenProvider } from '@project-fleet/api-client';

const KEY = 'fleet.dispatcher.session.v1';
/** Tab-scoped credentials survive reloads; one-time challenges stay in memory. */
export class WebSessionStorage implements SessionStorage, FirstLoginChallengeStorage, AccessTokenProvider {
  private challenge: FirstLoginChallenge | null = null;
  private readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  constructor(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = window.sessionStorage) { this.storage = storage; }
  async load(): Promise<StoredSession | null> {
    const raw = this.storage.getItem(KEY);
    if (!raw) return null;
    try {
      const value = JSON.parse(raw) as StoredSession;
      if (!value || typeof value.accessToken !== 'string' || typeof value.refreshToken !== 'string' || typeof value.accessTokenExpiresAt !== 'string'
        || !Number.isFinite(Date.parse(value.accessTokenExpiresAt))
        || (value.refreshTokenExpiresAt !== null && (typeof value.refreshTokenExpiresAt !== 'string' || !Number.isFinite(Date.parse(value.refreshTokenExpiresAt))))) throw new Error();
      return value;
    } catch { this.storage.removeItem(KEY); return null; }
  }
  async save(session: StoredSession) {
    try { this.storage.setItem(KEY, JSON.stringify(session)); }
    catch { throw new ApiError({ kind: 'configuration', code: 'SESSION_STORAGE_UNAVAILABLE', message: 'Не вдалося зберегти сесію в цій вкладці.' }); }
  }
  async clear() { this.storage.removeItem(KEY); }
  async getAccessToken() { return (await this.load())?.accessToken ?? null; }
  async loadFirstLoginChallenge() { return this.challenge ? { ...this.challenge } : null; }
  async saveFirstLoginChallenge(challenge: FirstLoginChallenge) { this.challenge = { ...challenge }; }
  async clearFirstLoginChallenge() { this.challenge = null; }
}
