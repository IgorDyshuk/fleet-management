import type { DeviceIdentity, DeviceInfo } from '@project-fleet/api-client';

export type MobilePlatform = 'ios' | 'android';

export interface InstallationIdStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface MobileBuildInfo {
  appVersion: string;
  buildNumber: string;
}

export interface PersistentDeviceIdentityDependencies {
  buildInfo: () => MobileBuildInfo;
  createInstallationId: () => string;
  installationIdStorage: InstallationIdStorage;
  platform: () => MobilePlatform;
}

export const INSTALLATION_ID_KEY = 'project-fleet.installation-id.v1';

/** Platform-independent stable installation identity for the mobile app. */
export class PersistentDeviceIdentity implements DeviceIdentity {
  private installationIdPromise: Promise<string> | null = null;

  private readonly dependencies: PersistentDeviceIdentityDependencies;

  constructor(dependencies: PersistentDeviceIdentityDependencies) {
    this.dependencies = dependencies;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const buildInfo = this.dependencies.buildInfo();
    return {
      appVersion: buildInfo.appVersion,
      buildNumber: buildInfo.buildNumber,
      installationId: await this.getInstallationId(),
      platform: this.dependencies.platform(),
    };
  }

  private getInstallationId(): Promise<string> {
    this.installationIdPromise ??= this.readOrCreateInstallationId();
    return this.installationIdPromise;
  }

  private async readOrCreateInstallationId(): Promise<string> {
    const storedId = await this.dependencies.installationIdStorage.getItem(
      INSTALLATION_ID_KEY,
    );
    if (storedId) {
      return storedId;
    }

    const installationId = this.dependencies.createInstallationId();
    await this.dependencies.installationIdStorage.setItem(
      INSTALLATION_ID_KEY,
      installationId,
    );
    return installationId;
  }
}
