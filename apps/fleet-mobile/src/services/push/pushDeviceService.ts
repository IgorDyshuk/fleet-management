import type { ApiTransport, DeviceInfo } from '@project-fleet/api-client';

export interface RegisterPushDeviceInput {
  appVersion: string;
  buildNumber: string;
  installationId: string;
  platform: DeviceInfo['platform'];
  pushProvider: 'expo';
  pushToken: string;
}

export interface RegisteredPushDevice {
  id: string;
  installationId: string;
  isActive: boolean;
  pushStatus: 'registered' | 'unregistered' | 'denied' | 'unavailable' | 'invalid' | 'replaced';
  version: number;
}

export interface PushDeviceHeartbeatInput {
  appVersion: string;
  buildNumber: string;
  pushStatus: 'registered' | 'denied' | 'unavailable';
}

const readDevice = (value: unknown): RegisteredPushDevice => {
  if (
    typeof value !== 'object'
    || value === null
    || Array.isArray(value)
    || typeof (value as Record<string, unknown>).id !== 'string'
    || typeof (value as Record<string, unknown>).installationId !== 'string'
    || typeof (value as Record<string, unknown>).isActive !== 'boolean'
    || typeof (value as Record<string, unknown>).pushStatus !== 'string'
    || typeof (value as Record<string, unknown>).version !== 'number'
  ) {
    throw new Error('The server returned an invalid device projection.');
  }
  return value as RegisteredPushDevice;
};

/** HTTP adapter for the backend device lifecycle; Expo APIs stay outside it. */
export class PushDeviceService {
  private readonly transport: ApiTransport;

  constructor(transport: ApiTransport) {
    this.transport = transport;
  }

  async register(input: RegisterPushDeviceInput) {
    return readDevice(await this.transport.request<unknown>({
      authenticated: true,
      body: input,
      method: 'POST',
      path: '/api/v1/devices/register',
    }));
  }

  async updateToken(
    deviceId: string,
    input: Omit<RegisterPushDeviceInput, 'installationId'>,
    idempotencyKey: string,
  ) {
    return readDevice(await this.transport.request<unknown>({
      authenticated: true,
      body: input,
      idempotencyKey,
      method: 'PATCH',
      path: `/api/v1/devices/${encodeURIComponent(deviceId)}/push-token`,
    }));
  }

  async heartbeat(deviceId: string, input: PushDeviceHeartbeatInput) {
    return readDevice(await this.transport.request<unknown>({
      authenticated: true,
      body: input,
      method: 'POST',
      path: `/api/v1/devices/${encodeURIComponent(deviceId)}/heartbeat`,
    }));
  }
}
