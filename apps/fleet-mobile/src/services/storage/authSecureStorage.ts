import {
  ApiError,
  type FirstLoginChallenge,
  type FirstLoginChallengeStorage,
  type SessionStorage,
  type StoredSession,
} from '@project-fleet/api-client';

export const SESSION_STORAGE_KEY = 'project-fleet.auth-session.v1';
export const FIRST_LOGIN_CHALLENGE_STORAGE_KEY =
  'project-fleet.first-login-challenge.v1';

const STORAGE_SCHEMA_VERSION = 1;

export interface SecureKeyValueStorage {
  deleteItem(key: string): Promise<void>;
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

interface StoredSessionRecord extends StoredSession {
  schemaVersion: typeof STORAGE_SCHEMA_VERSION;
}

interface FirstLoginChallengeRecord extends FirstLoginChallenge {
  schemaVersion: typeof STORAGE_SCHEMA_VERSION;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isStoredSession = (value: unknown): value is StoredSessionRecord => {
  if (!isRecord(value) || value.schemaVersion !== STORAGE_SCHEMA_VERSION) {
    return false;
  }

  return (
    typeof value.accessToken === 'string' &&
    typeof value.refreshToken === 'string' &&
    typeof value.accessTokenExpiresAt === 'string' &&
    (value.refreshTokenExpiresAt === null ||
      typeof value.refreshTokenExpiresAt === 'string') &&
    (value.registeredDeviceId === undefined ||
      typeof value.registeredDeviceId === 'string')
  );
};

const isFirstLoginChallenge = (
  value: unknown,
): value is FirstLoginChallengeRecord => {
  if (!isRecord(value) || value.schemaVersion !== STORAGE_SCHEMA_VERSION) {
    return false;
  }

  return (
    typeof value.passwordChangeToken === 'string' &&
    typeof value.passwordChangeTokenExpiresAt === 'string'
  );
};

const toStorageError = (operation: string, cause: unknown) =>
  new ApiError({
    cause,
    code: `SECURE_STORAGE_${operation.toUpperCase()}_FAILED`,
    kind: 'unknown',
    message: 'Secure authentication storage is unavailable.',
  });

const cloneSession = (session: StoredSession): StoredSession => ({ ...session });
const cloneChallenge = (challenge: FirstLoginChallenge): FirstLoginChallenge => ({
  ...challenge,
});

/**
 * Platform-independent codec and storage boundary. The mobile wrapper supplies
 * Keychain/Keystore; tests supply an in-memory adapter.
 */
export class AuthSecureStorage
  implements SessionStorage, FirstLoginChallengeStorage {
  private readonly storage: SecureKeyValueStorage;

  constructor(storage: SecureKeyValueStorage) {
    this.storage = storage;
  }

  async load(): Promise<StoredSession | null> {
    const serializedSession = await this.read(SESSION_STORAGE_KEY);
    if (!serializedSession) {
      return null;
    }

    try {
      const value: unknown = JSON.parse(serializedSession);
      if (isStoredSession(value)) {
        const { schemaVersion: _, ...session } = value;
        return cloneSession(session);
      }
    } catch {
      // Corrupted local credential data is discarded without exposing its value.
    }

    await this.remove(SESSION_STORAGE_KEY);
    return null;
  }

  async save(session: StoredSession): Promise<void> {
    const record: StoredSessionRecord = {
      ...cloneSession(session),
      schemaVersion: STORAGE_SCHEMA_VERSION,
    };
    await this.write(SESSION_STORAGE_KEY, JSON.stringify(record));
  }

  async clear(): Promise<void> {
    await Promise.all([
      this.remove(SESSION_STORAGE_KEY),
      this.remove(FIRST_LOGIN_CHALLENGE_STORAGE_KEY),
    ]);
  }

  async getAccessToken(): Promise<string | null> {
    return (await this.load())?.accessToken ?? null;
  }

  async loadFirstLoginChallenge(): Promise<FirstLoginChallenge | null> {
    const serializedChallenge = await this.read(FIRST_LOGIN_CHALLENGE_STORAGE_KEY);
    if (!serializedChallenge) {
      return null;
    }

    try {
      const value: unknown = JSON.parse(serializedChallenge);
      if (isFirstLoginChallenge(value)) {
        const { schemaVersion: _, ...challenge } = value;
        return cloneChallenge(challenge);
      }
    } catch {
      // Corrupted local challenge data is discarded without exposing its value.
    }

    await this.remove(FIRST_LOGIN_CHALLENGE_STORAGE_KEY);
    return null;
  }

  async saveFirstLoginChallenge(challenge: FirstLoginChallenge): Promise<void> {
    const record: FirstLoginChallengeRecord = {
      ...cloneChallenge(challenge),
      schemaVersion: STORAGE_SCHEMA_VERSION,
    };
    await this.write(FIRST_LOGIN_CHALLENGE_STORAGE_KEY, JSON.stringify(record));
  }

  async clearFirstLoginChallenge(): Promise<void> {
    await this.remove(FIRST_LOGIN_CHALLENGE_STORAGE_KEY);
  }

  private async read(key: string): Promise<string | null> {
    try {
      return await this.storage.getItem(key);
    } catch (error) {
      throw toStorageError('read', error);
    }
  }

  private async write(key: string, value: string): Promise<void> {
    try {
      await this.storage.setItem(key, value);
    } catch (error) {
      throw toStorageError('write', error);
    }
  }

  private async remove(key: string): Promise<void> {
    try {
      await this.storage.deleteItem(key);
    } catch (error) {
      throw toStorageError('clear', error);
    }
  }
}
