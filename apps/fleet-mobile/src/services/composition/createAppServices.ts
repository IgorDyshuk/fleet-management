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
  MockAuthService,
} from '@/services/auth/mockAuthService';
import {
  type DemoLoginCatalog,
  MockDemoLoginCatalog,
} from '@/services/auth/demoLoginCatalog';
import { ExpoDeviceIdentity } from '@/services/device/expoDeviceIdentity';
import { MockDriverService } from '@/services/driver/mockDriverService';
import { createMockFleetService } from '@/services/fleet/mockFleetService';
import { SessionAwareApiTransport } from '@/services/api/sessionAwareTransport';
import { SecureSessionStorage } from '@/services/storage/secureSessionStorage';
import {
  type AdminUsersService,
  mockAdminUsersService,
} from '@/features/admin/adminUsersModel';
import {
  type AdminOverviewService,
  mockAdminOverviewService,
} from '@/features/admin/adminOverviewModel';
import {
  type AdminVehiclesService,
  mockAdminVehiclesService,
  UnsupportedAdminVehiclesService,
} from '@/features/admin/adminVehiclesModel';
import { HttpAdminOverviewService } from '@/services/admin/httpAdminOverviewService';
import { HttpAdminUsersService } from '@/services/admin/httpAdminUsersService';

export interface AppServices {
  config: RuntimeConfig;
  apiTransport: ApiTransport | null;
  authService: AuthService;
  adminOverviewService: AdminOverviewService;
  adminUsersService: AdminUsersService;
  adminVehiclesService: AdminVehiclesService;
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
    const authService = new HttpAuthService(
      apiTransport,
      sessionStorage,
      httpConfig,
    );
    const authenticatedApiTransport = new SessionAwareApiTransport(
      apiTransport,
      authService,
    );

    return {
      config,
      apiTransport: authenticatedApiTransport,
      authService,
      adminOverviewService: new HttpAdminOverviewService(authenticatedApiTransport),
      adminUsersService: new HttpAdminUsersService(authenticatedApiTransport),
      // There is deliberately no hidden mock fallback in HTTP mode. Vehicle
      // endpoints and their server contract will be integrated separately.
      adminVehiclesService: new UnsupportedAdminVehiclesService(),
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
    adminOverviewService: mockAdminOverviewService,
    adminUsersService: mockAdminUsersService,
    adminVehiclesService: mockAdminVehiclesService,
    driverService,
    deviceIdentity,
    demoLoginCatalog: new MockDemoLoginCatalog(authService),
  };
};
