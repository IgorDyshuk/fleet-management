import type { SessionStorage, StoredSession } from '@project-fleet/api-client';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { MemorySessionStorage } from './memorySessionStorage';

const SESSION_STORAGE_KEY = 'project-fleet.auth-session.v1';

const isStoredSession = (value: unknown): value is StoredSession => {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const session = value as Partial<StoredSession>;
  return (
    typeof session.accessToken === 'string' &&
    typeof session.refreshToken === 'string' &&
    typeof session.accessTokenExpiresAt === 'string' &&
    (session.refreshTokenExpiresAt === null ||
      typeof session.refreshTokenExpiresAt === 'string')
  );
};

/** Stores credential material in Keychain/Keystore on iOS and Android. */
export class SecureSessionStorage implements SessionStorage {
  private readonly webFallback = new MemorySessionStorage();

  private async isAvailable() {
    return Platform.OS !== 'web' && (await SecureStore.isAvailableAsync());
  }

  async load(): Promise<StoredSession | null> {
    if (!(await this.isAvailable())) {
      return this.webFallback.load();
    }

    const serializedSession = await SecureStore.getItemAsync(SESSION_STORAGE_KEY);
    if (!serializedSession) {
      return null;
    }

    try {
      const session: unknown = JSON.parse(serializedSession);
      if (isStoredSession(session)) {
        return { ...session };
      }
    } catch {
      // A damaged local session is treated as signed out and removed below.
    }

    await SecureStore.deleteItemAsync(SESSION_STORAGE_KEY);
    return null;
  }

  async save(session: StoredSession): Promise<void> {
    if (!(await this.isAvailable())) {
      await this.webFallback.save(session);
      return;
    }

    await SecureStore.setItemAsync(
      SESSION_STORAGE_KEY,
      JSON.stringify(session),
      {
        keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
      },
    );
  }

  async clear(): Promise<void> {
    if (!(await this.isAvailable())) {
      await this.webFallback.clear();
      return;
    }

    await SecureStore.deleteItemAsync(SESSION_STORAGE_KEY);
  }
}
