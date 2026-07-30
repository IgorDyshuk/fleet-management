import type { OrderDetail, OrderListItem, OrdersService } from './ordersModel.ts';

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

  async getOrder(orderId: string): Promise<OrderDetail> {
    await Promise.resolve();
    if (this.shouldFail) {
      throw new Error('Mock orders request failed.');
    }
    const order = this.orders.find((item) => item.id === orderId);
    if (!order) {
      const error = new Error('Order not found.');
      Object.assign(error, { code: 'ORDER_NOT_FOUND' });
      throw error;
    }
    return {
      ...order,
      clientPriceMinor: 1250000,
      customerPhone: '+380671234567',
      deceasedWeightKg: order.id === 'mock-order-1245' ? null : 85,
      dispatcherComment: 'Під’їзд з боку внутрішнього двору. Зателефонувати за 10 хвилин.',
      dispatcherName: 'Іван Петренко',
      historyCount: order.id === 'mock-order-1248' ? 3 : 1,
      version: 1,
    };
  }
}
