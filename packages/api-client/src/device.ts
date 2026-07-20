export type ClientPlatform = 'ios' | 'android' | 'web';

export interface DeviceInfo {
  installationId: string;
  platform: ClientPlatform;
  appVersion: string;
  buildNumber: string;
}

export interface DeviceIdentity {
  getDeviceInfo(): Promise<DeviceInfo>;
}
