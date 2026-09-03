import type {
  OrderListItem,
  OrdersService,
} from '../orders/ordersModel.ts';
import { resolveMockAdminUserId } from '../mock/mockIdentity.ts';

export interface CompletedResourceOrder {
  completedAt: string;
  customerName: string | null;
  destinationAddress: string;
  driver: {
    id: string;
    name: string;
  };
  id: string;
  orderNumber: string;
  pickupAddress: string;
  vehicle: {
    id: string;
    name: string;
    registrationNumber: string;
  };
}

export interface ResourceOrderHistoryService {
  /** False until the HTTP backend exposes the dedicated history endpoints. */
  readonly isAvailable: boolean;
  /** Shared mock uses this to keep an already-open detail screen current. */
  readonly pollingIntervalMs?: number;
  listCompletedOrdersForDriver(driverId: string): Promise<CompletedResourceOrder[]>;
  listCompletedOrdersForVehicle(vehicleId: string): Promise<CompletedResourceOrder[]>;
}

type MockOrdersSource = Pick<OrdersService, 'listOrders'> & {
  readonly pollingIntervalMs?: number;
};

const cloneCompletedOrder = (item: CompletedResourceOrder): CompletedResourceOrder => ({
  ...item,
  driver: { ...item.driver },
  vehicle: { ...item.vehicle },
});

const sortNewestFirst = (items: readonly CompletedResourceOrder[]) =>
  [...items].sort((left, right) =>
    Date.parse(right.completedAt) - Date.parse(left.completedAt),
  );

const toCompletedResourceOrder = (
  order: OrderListItem,
): CompletedResourceOrder | null => {
  if (order.status !== 'completed') {
    return null;
  }

  // A shared mock process can outlive a Metro reload. Older processes do not
  // expose `completion`, but their completed projection still keeps the final
  // active shift and assigned board unchanged. Accept that legacy shape so a
  // completed trip is not hidden while the local server is being restarted.
  const completion = order.completion
    ?? (order.activeVehicleShift && order.assignedVehicle && order.updatedAt
      ? {
          completedAt: order.updatedAt,
          driver: order.activeVehicleShift.driver,
          vehicle: order.assignedVehicle,
        }
      : null);
  if (!completion) {
    return null;
  }

  return {
    completedAt: completion.completedAt,
    customerName: order.customerName,
    destinationAddress: order.destinationAddress,
    driver: {
      ...completion.driver,
      id: resolveMockAdminUserId(completion.driver.id),
    },
    id: order.id,
    orderNumber: order.orderNumber,
    pickupAddress: order.pickupAddress,
    vehicle: {
      id: completion.vehicle.id,
      name: completion.vehicle.model,
      registrationNumber:
        completion.vehicle.plateNumber
        ?? completion.vehicle.boardNumber,
    },
  };
};

/** Mock projection derived from the same live order state used by every role. */
export class MockResourceOrderHistoryService implements ResourceOrderHistoryService {
  readonly isAvailable = true;

  readonly pollingIntervalMs?: number;

  private readonly ordersService: MockOrdersSource;

  constructor(ordersService: MockOrdersSource) {
    this.ordersService = ordersService;
    this.pollingIntervalMs = ordersService.pollingIntervalMs;
  }

  private async listCompletedOrders() {
    const orders = await this.ordersService.listOrders();
    return sortNewestFirst(
      orders
        .map(toCompletedResourceOrder)
        .filter((item): item is CompletedResourceOrder => item !== null),
    );
  }

  async listCompletedOrdersForDriver(driverId: string) {
    const items = await this.listCompletedOrders();
    const resolvedDriverId = resolveMockAdminUserId(driverId);
    return items
      .filter((item) => item.driver.id === resolvedDriverId)
      .map(cloneCompletedOrder);
  }

  async listCompletedOrdersForVehicle(vehicleId: string) {
    const items = await this.listCompletedOrders();
    return items
      .filter((item) => item.vehicle.id === vehicleId)
      .map(cloneCompletedOrder);
  }
}

/** The UI stays explicit in HTTP mode until the dedicated backend contract lands. */
export class PendingResourceOrderHistoryService implements ResourceOrderHistoryService {
  readonly isAvailable = false;

  async listCompletedOrdersForDriver(): Promise<CompletedResourceOrder[]> {
    return [];
  }

  async listCompletedOrdersForVehicle(): Promise<CompletedResourceOrder[]> {
    return [];
  }
}
