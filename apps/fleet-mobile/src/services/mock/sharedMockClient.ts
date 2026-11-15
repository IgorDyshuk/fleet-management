import { ApiError } from '@project-fleet/api-client';

import type { AdminOverviewModel, AdminOverviewService } from '../../features/admin/adminOverviewModel.ts';
import type { AdminUsersService } from '../../features/admin/adminUsersModel.ts';
import type { AdminVehiclesService } from '../../features/admin/adminVehiclesModel.ts';
import { MockDriverService } from '../driver/mockDriverService.ts';
import type { FleetService } from '../fleet/types.ts';
import type { MockScenarioControls } from './createMockScenario.ts';
import type {
  AssignVehicleInput,
  CreateOrderInput,
  OrderCommandInput,
  OrderDetail,
  OrderHistoryEntry,
  OrderHistoryPage,
  OrderHistoryPageRequestOptions,
  OrderListItem,
  OrderOperationTypeOption,
  OrderVehicleCandidate,
  OrdersService,
  PendingUrgentAssignmentInput,
  ReassignVehicleInput,
  TerminalOrdersPage,
  TerminalOrdersPageRequestOptions,
  UpdateOrderInput,
} from '../orders/ordersModel.ts';
import type {
  BreakdownReason,
  DriverShift,
  DriverTrip,
  UrgentRejectionReason,
} from '@project-fleet/shared';

const sharedMockUserCapabilities = {
  deletion: true,
  activation: true,
  edit: true,
  reset_password: true,
  role: true,
  sessions: true,
} as const;

const sharedMockVehicleCapabilities = {
  assign_driver: true,
  create: true,
  edit: true,
  lifecycle: true,
  maintenance: true,
} as const;

interface SharedMockErrorBody {
  code?: string;
  kind?: string;
  message?: string;
  retryable?: boolean;
  status?: number;
}

class SharedMockRpcClient {
  private readonly baseUrl: string;

  private readonly timeoutMs: number;

  private readonly getActorUserId: () => string | null;

  constructor(baseUrl: string, timeoutMs: number, getActorUserId: () => string | null) {
    this.getActorUserId = getActorUserId;
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.timeoutMs = timeoutMs;
  }

  async call<TResult>(service: string, method: string, args: readonly unknown[] = []) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(`${this.baseUrl}/__mock/rpc`, {
        body: JSON.stringify({ actorUserId: this.getActorUserId(), args, method, service }),
        headers: { 'content-type': 'application/json' },
        method: 'POST',
        signal: controller.signal,
      });
      const body = await response.json() as { error?: SharedMockErrorBody; result?: TResult };
      if (!response.ok || body.error) {
        const error = body.error ?? {};
        throw new ApiError({
          code: error.code ?? 'SHARED_MOCK_REQUEST_FAILED',
          kind: (error.kind as ConstructorParameters<typeof ApiError>[0]['kind']) ?? 'unknown',
          message: error.message ?? 'Спільний mock-сервер повернув помилку.',
          retryable: error.retryable,
          status: error.status ?? response.status,
        });
      }
      return body.result as TResult;
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }
      throw new ApiError({
        cause: error,
        code: 'SHARED_MOCK_UNAVAILABLE',
        kind: 'network',
        message: 'Не вдалося підключитися до спільного mock-сервера.',
        retryable: true,
      });
    } finally {
      clearTimeout(timeout);
    }
  }

  reset() {
    return this.call<void>('system', 'reset');
  }
}

class SharedMockOrdersService implements OrdersService {
  readonly pollingIntervalMs = 1_000;

  private readonly client: SharedMockRpcClient;

  constructor(client: SharedMockRpcClient) {
    this.client = client;
  }

  assignVehicle(orderId: string, input: AssignVehicleInput) {
    return this.client.call<OrderDetail>('orders', 'assignVehicle', [orderId, input]);
  }

  reassignVehicle(orderId: string, input: ReassignVehicleInput) {
    return this.assignVehicle(orderId, input);
  }

  cancelPendingUrgentAssignment(orderId: string, input: PendingUrgentAssignmentInput) {
    return this.client.call<OrderDetail>('orders', 'cancelPendingUrgentAssignment', [orderId, input]);
  }

  cancelOrder(orderId: string, input: OrderCommandInput) {
    return this.client.call<OrderDetail>('orders', 'cancelOrder', [orderId, input]);
  }

  confirmAssignmentReview(orderId: string, input: OrderCommandInput) {
    return this.client.call<OrderDetail>('orders', 'confirmAssignmentReview', [orderId, input]);
  }

  createOrder(input: CreateOrderInput) {
    return this.client.call<OrderDetail>('orders', 'createOrder', [input]);
  }

  getOrder(orderId: string) {
    return this.client.call<OrderDetail>('orders', 'getOrder', [orderId]);
  }

  listOrderHistory(orderId: string) {
    return this.client.call<OrderHistoryEntry[]>('orders', 'listOrderHistory', [orderId]);
  }

  async listOrderHistoryPage(
    orderId: string,
    options: OrderHistoryPageRequestOptions = {},
  ): Promise<OrderHistoryPage> {
    const items = await this.listOrderHistory(orderId);
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
    const offset = options.cursor ? Number.parseInt(options.cursor, 10) : 0;
    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw new ApiError({
        code: 'HISTORY_CURSOR_INVALID',
        kind: 'invalid_response',
        message: 'Неправильний курсор історії замовлення.',
      });
    }
    const page = items.slice(offset, offset + limit);
    const nextOffset = offset + page.length;
    const hasMore = nextOffset < items.length;
    return { hasMore, items: page, nextCursor: hasMore ? String(nextOffset) : null };
  }

  listOrders() {
    return this.client.call<OrderListItem[]>('orders', 'listOrders');
  }

  listOperationalOrders() {
    return this.client.call<OrderListItem[]>('orders', 'listOperationalOrders');
  }

  listTerminalOrdersPage(options: TerminalOrdersPageRequestOptions) {
    const { signal: _signal, ...serializableOptions } = options;
    return this.client.call<TerminalOrdersPage>(
      'orders',
      'listTerminalOrdersPage',
      [serializableOptions],
    );
  }

  listOperationTypes() {
    return this.client.call<OrderOperationTypeOption[]>('orders', 'listOperationTypes');
  }

  listVehicleCandidates(orderId: string, durationMinutes?: number) {
    return this.client.call<readonly OrderVehicleCandidate[]>('orders', 'listVehicleCandidates', [orderId, durationMinutes]);
  }

  reportInProgressProblem(orderId: string, input: OrderCommandInput) {
    return this.client.call<OrderDetail>('orders', 'reportInProgressProblem', [orderId, input]);
  }

  timeoutPendingUrgentAssignment(orderId: string, input: PendingUrgentAssignmentInput) {
    return this.client.call<OrderDetail>('orders', 'timeoutPendingUrgentAssignment', [orderId, input]);
  }

  updateOrder(orderId: string, input: UpdateOrderInput) {
    return this.client.call<OrderDetail>('orders', 'updateOrder', [orderId, input]);
  }
}

class SharedMockFleetService implements FleetService {
  private readonly client: SharedMockRpcClient;

  constructor(client: SharedMockRpcClient) {
    this.client = client;
  }

  acceptUrgentTrip(actorUserId: string, tripId: string) {
    return this.client.call<DriverTrip>('fleet', 'acceptUrgentTrip', [actorUserId, tripId]);
  }

  advanceTrip(actorUserId: string, tripId: string) {
    return this.client.call<DriverTrip>('fleet', 'advanceTrip', [actorUserId, tripId]);
  }

  endShift(actorUserId: string, shiftId: string) {
    return this.client.call<DriverShift>('fleet', 'endShift', [actorUserId, shiftId]);
  }

  getSnapshot() {
    return this.client.call<Awaited<ReturnType<FleetService['getSnapshot']>>>('fleet', 'getSnapshot');
  }

  rejectUrgentTrip(
    actorUserId: string,
    tripId: string,
    reason: UrgentRejectionReason,
    comment?: string,
  ) {
    return this.client.call<DriverTrip>('fleet', 'rejectUrgentTrip', [actorUserId, tripId, reason, comment ?? '']);
  }

  reportBreakdown(
    actorUserId: string,
    shiftId: string,
    reason: BreakdownReason,
    comment?: string,
  ) {
    return this.client.call<DriverShift>('fleet', 'reportBreakdown', [actorUserId, shiftId, reason, comment ?? '']);
  }

  reportUrgentTripVehicleProblem(
    actorUserId: string,
    tripId: string,
    reason: BreakdownReason,
    comment?: string,
  ) {
    return this.client.call<DriverShift>('fleet', 'reportUrgentTripVehicleProblem', [actorUserId, tripId, reason, comment ?? '']);
  }

  startShift(driverId: string, vehicleId: string) {
    return this.client.call<DriverShift>('fleet', 'startShift', [driverId, vehicleId]);
  }
}

const createRpcService = <TService extends object>(
  client: SharedMockRpcClient,
  service: string,
  properties: Readonly<Record<string, unknown>> = {},
) => new Proxy({} as TService, {
  get: (_target, property) => {
    if (typeof property !== 'string' || property === 'then' || property === 'subscribe') {
      return undefined;
    }
    if (property in properties) {
      return properties[property];
    }
    return (...args: unknown[]) => client.call(service, property, args);
  },
});

export interface SharedMockScenarioClient {
  adminOverviewService: AdminOverviewService;
  adminUsersService: AdminUsersService;
  adminVehiclesService: AdminVehiclesService;
  driverService: MockDriverService;
  mockScenario: MockScenarioControls;
  ordersService: OrdersService;
  reset(): Promise<void>;
  assertUserAccess(userId: string): Promise<void>;
}

export const createSharedMockScenarioClient = ({
  baseUrl,
  getActorUserId,
  timeoutMs,
}: {
  baseUrl: string;
  getActorUserId: () => string | null;
  timeoutMs: number;
}): SharedMockScenarioClient => {
  const client = new SharedMockRpcClient(baseUrl, timeoutMs, getActorUserId);
  const fleetService = new SharedMockFleetService(client);
  const driverService = new MockDriverService(getActorUserId, fleetService) as MockDriverService & {
    pollingIntervalMs: number;
  };
  driverService.pollingIntervalMs = 1_000;

  return {
    // Expose only supported methods. A generic RPC proxy would fabricate the
    // optional listRecentEventsPage and prevent the screen's local pagination.
    adminOverviewService: {
      pollingIntervalMs: 1_000,
      getOverview: () => client.call<AdminOverviewModel>('adminOverview', 'getOverview'),
    },
    adminUsersService: createRpcService(client, 'adminUsers', {
      capabilities: sharedMockUserCapabilities,
      isReadOnly: false,
    }),
    adminVehiclesService: createRpcService(client, 'adminVehicles', {
      capabilities: sharedMockVehicleCapabilities,
      isReadOnly: false,
    }),
    driverService,
    mockScenario: createRpcService(client, 'mockScenario'),
    ordersService: new SharedMockOrdersService(client),
    reset: () => client.reset(),
    assertUserAccess: (userId) => client.call<void>('authAccess', 'assertUserAccess', [userId]),
  };
};
