import {
  ApiError,
  FetchApiTransport,
  HttpAuthService,
  type ApiTransport,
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
  apiTransport: ApiTransport | null;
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
    const apiTransport = new FetchApiTransport({
      ...httpConfig,
      tokenProvider: sessionStorage,
    });

    return {
      config,
      apiTransport,
      authService: new HttpAuthService(apiTransport, sessionStorage, httpConfig),
      // Driver endpoints are not connected yet. HTTP Auth is intentionally
      // combined with the existing mock driver data for this transition stage.
      driverService: new MockDriverService(
        () => 'user-driver-1',
        createMockFleetService(),
      ),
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
    apiTransport: null,
    authService,
    driverService,
    deviceIdentity,
    demoLoginCatalog: new MockDemoLoginCatalog(mockDemoAccounts),
  };
};
