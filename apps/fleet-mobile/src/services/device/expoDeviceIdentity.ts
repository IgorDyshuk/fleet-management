import { ApiError, type DeviceIdentity } from '@project-fleet/api-client';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import {
  type InstallationIdStorage,
  PersistentDeviceIdentity,
  type MobilePlatform,
} from './persistentDeviceIdentity';

class ExpoInstallationIdStorage implements InstallationIdStorage {
  async getItem(key: string): Promise<string | null> {
    return SecureStore.getItemAsync(key);
  }

  async setItem(key: string, value: string): Promise<void> {
    await SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
  }
}

const getMobilePlatform = (): MobilePlatform => {
  if (Platform.OS === 'ios' || Platform.OS === 'android') {
    return Platform.OS;
  }

  throw new ApiError({
    code: 'DEVICE_PLATFORM_UNSUPPORTED',
    kind: 'configuration',
    message: 'Mobile authentication is supported only on iOS and Android.',
  });
};

const getBuildInfo = () => {
  const expoConfig = Constants.expoConfig;
  const nativeBuildNumber =
    Platform.OS === 'ios'
      ? expoConfig?.ios?.buildNumber
      : expoConfig?.android?.versionCode?.toString();

  return {
    appVersion: expoConfig?.version ?? 'development',
    buildNumber: nativeBuildNumber ?? 'development',
  };
};

/** Stable per-install identity for iOS and Android, never tied to a user. */
export class ExpoDeviceIdentity implements DeviceIdentity {
  private readonly identity = new PersistentDeviceIdentity({
    buildInfo: getBuildInfo,
    createInstallationId: () => Crypto.randomUUID(),
    installationIdStorage: new ExpoInstallationIdStorage(),
    platform: getMobilePlatform,
  });

  async getDeviceInfo() {
    return this.identity.getDeviceInfo();
  }
}
