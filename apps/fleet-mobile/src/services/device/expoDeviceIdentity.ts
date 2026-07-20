import type {
  ClientPlatform,
  DeviceIdentity,
  DeviceInfo,
} from '@project-fleet/api-client';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const INSTALLATION_ID_KEY = 'project-fleet.installation-id.v1';

const getPlatform = (): ClientPlatform => {
  if (Platform.OS === 'ios' || Platform.OS === 'android') {
    return Platform.OS;
  }

  return 'web';
};

const getWebStorage = () => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

/** Stable per-install identity that never depends on the signed-in user. */
export class ExpoDeviceIdentity implements DeviceIdentity {
  private installationIdPromise: Promise<string> | null = null;

  async getDeviceInfo(): Promise<DeviceInfo> {
    const expoConfig = Constants.expoConfig;
    const nativeBuildNumber =
      Platform.OS === 'ios'
        ? expoConfig?.ios?.buildNumber
        : expoConfig?.android?.versionCode?.toString();

    return {
      installationId: await this.getInstallationId(),
      platform: getPlatform(),
      appVersion: expoConfig?.version ?? '0.1.0',
      buildNumber: nativeBuildNumber ?? 'development',
    };
  }

  private getInstallationId(): Promise<string> {
    this.installationIdPromise ??= this.readOrCreateInstallationId();
    return this.installationIdPromise;
  }

  private async readOrCreateInstallationId(): Promise<string> {
    if (Platform.OS !== 'web' && (await SecureStore.isAvailableAsync())) {
      const storedId = await SecureStore.getItemAsync(INSTALLATION_ID_KEY);
      if (storedId) {
        return storedId;
      }

      const installationId = Crypto.randomUUID();
      await SecureStore.setItemAsync(INSTALLATION_ID_KEY, installationId, {
        keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
      });
      return installationId;
    }

    const webStorage = getWebStorage();
    const storedId = webStorage?.getItem(INSTALLATION_ID_KEY);
    if (storedId) {
      return storedId;
    }

    const installationId = Crypto.randomUUID();
    webStorage?.setItem(INSTALLATION_ID_KEY, installationId);
    return installationId;
  }
}
