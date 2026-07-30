import type { OrderListItem, OrdersService } from './ordersModel.ts';

const cloneOrders = (orders: readonly OrderListItem[]) =>
  orders.map((order) => ({ ...order }));

export interface MockOrdersServiceOptions {
  orders?: readonly OrderListItem[];
  shouldFail?: boolean;
}

export class MockOrdersService implements OrdersService {
  private readonly orders: OrderListItem[];

  private shouldFail: boolean;

  constructor({ orders = [], shouldFail = false }: MockOrdersServiceOptions = {}) {
    this.orders = cloneOrders(orders);
    this.shouldFail = shouldFail;
  }

  setShouldFail(shouldFail: boolean) {
    this.shouldFail = shouldFail;
  }

  async listOrders(): Promise<OrderListItem[]> {
    // Preserve asynchronous service semantics even when the source is local.
    await Promise.resolve();
    if (this.shouldFail) {
      throw new Error('Mock orders request failed.');
    }
    return cloneOrders(this.orders);
  }
}
