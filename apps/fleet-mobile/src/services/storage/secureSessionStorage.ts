import type {
  FirstLoginChallenge,
  FirstLoginChallengeStorage,
  SessionStorage,
  StoredSession,
} from '@project-fleet/api-client';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import {
  AuthSecureStorage,
  type SecureKeyValueStorage,
} from './authSecureStorage';

class MemorySecureKeyValueStorage implements SecureKeyValueStorage {
  private readonly values = new Map<string, string>();

  async deleteItem(key: string): Promise<void> {
    this.values.delete(key);
  }

  async getItem(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }

  async setItem(key: string, value: string): Promise<void> {
    this.values.set(key, value);
  }
}

class ExpoSecureKeyValueStorage implements SecureKeyValueStorage {
  async deleteItem(key: string): Promise<void> {
    await SecureStore.deleteItemAsync(key);
  }

  async getItem(key: string): Promise<string | null> {
    return SecureStore.getItemAsync(key);
  }

  async setItem(key: string, value: string): Promise<void> {
    await SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
  }
}

/** Stores credential material in Keychain/Keystore on iOS and Android. */
export class SecureSessionStorage
  implements SessionStorage, FirstLoginChallengeStorage {
  private readonly nativeStorage = new AuthSecureStorage(
    new ExpoSecureKeyValueStorage(),
  );

  private readonly webFallback = new AuthSecureStorage(
    new MemorySecureKeyValueStorage(),
  );

  private async isAvailable() {
    return Platform.OS !== 'web' && (await SecureStore.isAvailableAsync());
  }

  private async storage() {
    return (await this.isAvailable()) ? this.nativeStorage : this.webFallback;
  }

  async load(): Promise<StoredSession | null> {
    return (await this.storage()).load();
  }

  async save(session: StoredSession): Promise<void> {
    await (await this.storage()).save(session);
  }

  async clear(): Promise<void> {
    await (await this.storage()).clear();
  }

  async getAccessToken(): Promise<string | null> {
    return (await this.storage()).getAccessToken();
  }

  async loadFirstLoginChallenge(): Promise<FirstLoginChallenge | null> {
    return (await this.storage()).loadFirstLoginChallenge();
  }

  async saveFirstLoginChallenge(challenge: FirstLoginChallenge): Promise<void> {
    await (await this.storage()).saveFirstLoginChallenge(challenge);
  }

  async clearFirstLoginChallenge(): Promise<void> {
    await (await this.storage()).clearFirstLoginChallenge();
  }
}
