import type {
  DeviceIdentity,
  DeviceInfo,
} from '@project-fleet/api-client';

const INSTALLATION_ID_STORAGE_KEY = 'project-fleet.installation-id';

const createInstallationId = () => {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }

  return `web-${Date.now()}-${Math.random().toString(36).slice(2)}`;
};

const readInstallationId = () => {
  try {
    const storedId = globalThis.localStorage?.getItem(
      INSTALLATION_ID_STORAGE_KEY,
    );
    if (storedId) {
      return storedId;
    }

    const installationId = createInstallationId();
    globalThis.localStorage?.setItem(
      INSTALLATION_ID_STORAGE_KEY,
      installationId,
    );
    return installationId;
  } catch {
    return createInstallationId();
  }
};

export class WebDeviceIdentity implements DeviceIdentity {
  private readonly installationId = readInstallationId();

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      installationId: this.installationId,
      platform: 'web',
      appVersion: '0.0.0',
      buildNumber: 'development',
    };
  }
}
