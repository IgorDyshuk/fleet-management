import {
  ApiError,
  HttpAdminUsersService,
  HttpAuthService,
  type AdminUsersService,
  type AuthService,
  type DeviceIdentity,
} from '@project-fleet/api-client';

import { readRuntimeConfig, type RuntimeConfig } from '../config/runtime';
import { MockAdminUsersService } from './mock/MockAdminUsersService';
import { MockAuthService } from './mock/MockAuthService';
import { MockUsersStore } from './mock/MockUsersStore';
import { WebDeviceIdentity } from './device/WebDeviceIdentity';
import { MemorySessionStorage } from './session/MemorySessionStorage';

export interface AppServices {
  authService: AuthService;
  adminUsersService: AdminUsersService;
  deviceIdentity: DeviceIdentity;
}

export const createAppServices = (
  config: RuntimeConfig = readRuntimeConfig(),
): AppServices => {
  const sessionStorage = new MemorySessionStorage();
  const deviceIdentity = new WebDeviceIdentity();

  if (config.apiMode === 'http') {
    if (!config.apiBaseUrl) {
      throw new ApiError({
        kind: 'configuration',
        code: 'API_BASE_URL_REQUIRED',
        message: 'VITE_API_BASE_URL is required in HTTP mode.',
      });
    }

    const httpConfig = {
      baseUrl: config.apiBaseUrl,
      timeoutMs: config.apiTimeoutMs,
    };

    return {
      authService: new HttpAuthService(httpConfig, sessionStorage),
      adminUsersService: new HttpAdminUsersService(httpConfig),
      deviceIdentity,
    };
  }

  const usersStore = new MockUsersStore();

  return {
    authService: new MockAuthService(usersStore, sessionStorage),
    adminUsersService: new MockAdminUsersService(usersStore),
    deviceIdentity,
  };
};
