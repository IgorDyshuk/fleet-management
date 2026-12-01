import {
  ApiError,
  FetchApiTransport,
  HttpAuthService,
  ObservableSessionStorage, RealtimeEventsClient, SingleFlightApiTransport,
  type ApiTransport,
  type AuthService,
  type DeviceIdentity,
  type DriverService,
} from '@project-fleet/api-client';

import { readRuntimeConfig, type RuntimeConfig } from '@/config/runtime';
import {
  type DemoLoginCatalog,
  MockDemoLoginCatalog,
} from '@/services/auth/demoLoginCatalog';
import { MockAuthService } from '@/services/auth/mockAuthService';
import { ExpoDeviceIdentity } from '@/services/device/expoDeviceIdentity';
import { HttpMobileDriverService } from '@/services/driver/httpMobileDriverService';
import {
  createMockScenario,
  type MockScenarioControls,
} from '@/services/mock/createMockScenario';
import { createSharedMockScenarioClient } from '@/services/mock/sharedMockClient';
import { SessionAwareApiTransport } from '@/services/api/sessionAwareTransport';
import { SecureSessionStorage } from '@/services/storage/secureSessionStorage';
import { type AdminUsersService } from '@/features/admin/adminUsersModel';
import {
  type AdminOverviewService,
} from '@/features/admin/adminOverviewModel';
import {
  type AdminVehiclesService,
} from '@/features/admin/adminVehiclesModel';
import { HttpAdminOverviewService } from '@/services/admin/httpAdminOverviewService';
import { InMemoryAdminRecentEventsJournal } from '@/services/admin/adminRecentEventsJournal';
import { HttpAdminUsersService } from '@/services/admin/httpAdminUsersService';
import { HttpAdminVehiclesService } from '@/services/admin/httpAdminVehiclesService';
import { HttpOrdersService } from '@/services/orders/httpOrdersService';
import { PushDeviceService } from '@/services/push/pushDeviceService';
import {
  MockResourceOrderHistoryService,
  type ResourceOrderHistoryService,
} from '@/services/resources/resourceOrderHistoryService';
import { HttpResourceOrderHistoryService } from '@/services/resources/httpResourceOrderHistoryService';
import {
  type OrdersService,
} from '@/services/orders/ordersModel';

export interface AppServices {
  config: RuntimeConfig;
  realtime?: RealtimeEventsClient;
  apiTransport: ApiTransport | null;
  authService: AuthService;
  adminOverviewService: AdminOverviewService;
  adminUsersService: AdminUsersService;
  logistUsersService: AdminUsersService;
  adminVehiclesService: AdminVehiclesService;
  logistVehiclesService: AdminVehiclesService;
  driverService: DriverService;
  mockScenario: MockScenarioControls | null;
  ordersService: OrdersService;
  resourceOrderHistoryService: ResourceOrderHistoryService;
  logistResourceOrderHistoryService: ResourceOrderHistoryService;
  pushDeviceService: PushDeviceService | null;
  deviceIdentity: DeviceIdentity;
  demoLoginCatalog: DemoLoginCatalog | null;
}

export const createAppServices = (): AppServices => {
  const config = readRuntimeConfig();
  const sessionStorage = new ObservableSessionStorage(new SecureSessionStorage());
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
      ...(__DEV__ ? { fetchImplementation: ((input, init) => {
        const url = new URL(String(input));
        console.info('[Fleet HTTP]', init?.method ?? 'GET', url.pathname, {
          lifecycle: url.searchParams.get('lifecycle'),
          status: url.searchParams.get('status'),
          limit: url.searchParams.get('limit'),
          hasCursor: url.searchParams.has('cursor'),
          hasSearch: url.searchParams.has('search'),
        });
        return fetch(input, init);
      }) as typeof fetch } : {}),
    });
    const authService = new HttpAuthService(
      apiTransport,
      sessionStorage,
      httpConfig,
    );
    const authenticatedApiTransport = new SingleFlightApiTransport(new SessionAwareApiTransport(
      apiTransport,
      authService,
    ));
    sessionStorage.subscribe(() => authenticatedApiTransport.clear());
    const realtime = new RealtimeEventsClient({ origin: config.apiBaseUrl, storage: sessionStorage, auth: authService });
    const adminRecentEventsJournal = new InMemoryAdminRecentEventsJournal();

    return {
      config,
      apiTransport: authenticatedApiTransport,
      realtime,
      authService,
      adminOverviewService: new HttpAdminOverviewService(
        authenticatedApiTransport,
        adminRecentEventsJournal,
      ),
      adminUsersService: new HttpAdminUsersService(
        authenticatedApiTransport,
        adminRecentEventsJournal,
      ),
      logistUsersService: new HttpAdminUsersService(
        authenticatedApiTransport,
        adminRecentEventsJournal,
        { scope: 'logist' },
      ),
      // Stage 1: real Vehicles reads, with mutations deliberately disabled.
      adminVehiclesService: new HttpAdminVehiclesService(
        authenticatedApiTransport,
        adminRecentEventsJournal,
      ),
      logistVehiclesService: new HttpAdminVehiclesService(
        authenticatedApiTransport,
        adminRecentEventsJournal,
        {
          capabilities: {
            assign_driver: true,
            create: false,
            edit: false,
            lifecycle: false,
            maintenance: true,
          },
        },
      ),
      driverService: new HttpMobileDriverService(
        authenticatedApiTransport,
        deviceIdentity,
        adminRecentEventsJournal,
        sessionStorage,
      ),
      // Shared dispatcher/admin read model. The screens themselves keep the
      // admin surface read-only; command permissions remain server-enforced.
      ordersService: new HttpOrdersService(authenticatedApiTransport),
      resourceOrderHistoryService: new HttpResourceOrderHistoryService(
        authenticatedApiTransport,
      ),
      logistResourceOrderHistoryService: new HttpResourceOrderHistoryService(
        authenticatedApiTransport,
        { scope: 'logist' },
      ),
      pushDeviceService: new PushDeviceService(authenticatedApiTransport),
      mockScenario: null,
      deviceIdentity,
      demoLoginCatalog: null,
    };
  }

  if (config.apiMode === 'shared_mock') {
    if (!config.apiBaseUrl) {
      throw new ApiError({
        kind: 'configuration',
        code: 'API_BASE_URL_REQUIRED',
        message: 'Адресу спільного mock-сервера не налаштовано.',
      });
    }

    const authService = new MockAuthService(sessionStorage);
    const sharedScenario = createSharedMockScenarioClient({
      baseUrl: config.apiBaseUrl,
      getActorUserId: () => authService.getAuthenticatedUserId(),
      timeoutMs: config.apiTimeoutMs,
    });

    authService.setAccessGuard((userId) => sharedScenario.assertUserAccess(userId));

    return {
      config,
      apiTransport: null,
      authService,
      adminOverviewService: sharedScenario.adminOverviewService,
      adminUsersService: sharedScenario.adminUsersService,
      logistUsersService: sharedScenario.adminUsersService,
      adminVehiclesService: sharedScenario.adminVehiclesService,
      logistVehiclesService: sharedScenario.adminVehiclesService,
      driverService: sharedScenario.driverService,
      mockScenario: sharedScenario.mockScenario,
      ordersService: sharedScenario.ordersService,
      resourceOrderHistoryService: new MockResourceOrderHistoryService(
        sharedScenario.ordersService,
      ),
      logistResourceOrderHistoryService: new MockResourceOrderHistoryService(
        sharedScenario.ordersService,
      ),
      pushDeviceService: null,
      deviceIdentity,
      demoLoginCatalog: new MockDemoLoginCatalog(
        authService,
        sharedScenario.reset,
      ),
    };
  }

  const scenario = createMockScenario(sessionStorage);

  return {
    config,
    apiTransport: null,
    authService: scenario.authService,
    adminOverviewService: scenario.adminOverviewService,
    adminUsersService: scenario.adminUsersService,
    logistUsersService: scenario.adminUsersService,
    adminVehiclesService: scenario.adminVehiclesService,
    logistVehiclesService: scenario.adminVehiclesService,
    driverService: scenario.driverService,
    mockScenario: scenario.mockScenario,
    ordersService: scenario.ordersService,
    resourceOrderHistoryService: new MockResourceOrderHistoryService(
      scenario.ordersService,
    ),
    logistResourceOrderHistoryService: new MockResourceOrderHistoryService(
      scenario.ordersService,
    ),
    pushDeviceService: null,
    deviceIdentity,
    demoLoginCatalog: new MockDemoLoginCatalog(scenario.authService),
  };
};
