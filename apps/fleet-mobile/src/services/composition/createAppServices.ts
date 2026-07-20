import {
  ApiError,
  HttpAuthService,
  HttpDriverService,
  type AuthService,
  type DeviceIdentity,
  type DriverService,
} from '@project-fleet/api-client';

import { readRuntimeConfig, type RuntimeConfig } from '@/config/runtime';
import {
  mockDemoAccounts,
  MockAuthService,
} from '@/services/auth/mockAuthService';
import {
  type DemoLoginCatalog,
  MockDemoLoginCatalog,
} from '@/services/auth/demoLoginCatalog';
import { ExpoDeviceIdentity } from '@/services/device/expoDeviceIdentity';
import { MockDriverService } from '@/services/driver/mockDriverService';
import { createMockFleetService } from '@/services/fleet/mockFleetService';
import { SecureSessionStorage } from '@/services/storage/secureSessionStorage';

export interface AppServices {
  config: RuntimeConfig;
  authService: AuthService;
  driverService: DriverService;
  deviceIdentity: DeviceIdentity;
  demoLoginCatalog: DemoLoginCatalog | null;
}

export const createAppServices = (): AppServices => {
  const config = readRuntimeConfig();
  const sessionStorage = new SecureSessionStorage();
  const deviceIdentity = new ExpoDeviceIdentity();

  if (config.apiMode === 'http') {
    if (!config.apiBaseUrl) {
      throw new ApiError({
        kind: 'configuration',
        code: 'API_BASE_URL_REQUIRED',
        message: 'Адресу backend не налаштовано.',
      });
    }

    const httpConfig = {
      baseUrl: config.apiBaseUrl,
      timeoutMs: config.apiTimeoutMs,
    };

    return {
      config,
      authService: new HttpAuthService(httpConfig, sessionStorage),
      driverService: new HttpDriverService(httpConfig),
      deviceIdentity,
      demoLoginCatalog: null,
    };
  }

  const authService = new MockAuthService(sessionStorage);
  const driverService = new MockDriverService(
    () => authService.getAuthenticatedUserId(),
    createMockFleetService(),
  );

  return {
    config,
    authService,
    driverService,
    deviceIdentity,
    demoLoginCatalog: new MockDemoLoginCatalog(mockDemoAccounts),
  };
};
