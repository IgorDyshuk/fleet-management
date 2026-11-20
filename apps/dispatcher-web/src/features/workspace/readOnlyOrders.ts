import { MockOrdersService } from '../../../../fleet-mobile/src/services/orders/mockOrdersService.ts';
import { createPreviewOrderFixtures } from './previewOrderFixtures.ts';
import { createPreviewHistory, PREVIEW_HISTORY_ORDER_ID } from './previewHistoryFixtures.ts';
import type { OrdersService } from './domain';

// Only reads cross this boundary. HTTP configuration never creates a transport
// in this preview, and role-specific mutation methods are not exposed to UI.
export type DispatcherReadService = Pick<OrdersService,
  'listOperationalOrders' | 'listTerminalOrdersPage' | 'getOrder' | 'listOrderHistoryPage'>;

export const createReadOnlyOrders = (): DispatcherReadService => {
  const fixtures = createPreviewOrderFixtures();
  const mock = new MockOrdersService({ orders: fixtures });
  const history = createPreviewHistory(fixtures.find((order) => order.id === PREVIEW_HISTORY_ORDER_ID)!);
  return {
    listOperationalOrders: async (options) => (await mock.listOperationalOrders(options)).map((order) =>
      order.id === PREVIEW_HISTORY_ORDER_ID ? { ...order, version: history.length } : order),
    listTerminalOrdersPage: (options) => mock.listTerminalOrdersPage(options),
    getOrder: async (id) => {
      const order = await mock.getOrder(id);
      return id === PREVIEW_HISTORY_ORDER_ID ? { ...order, version: history.length, historyCount: history.length } : order;
    },
    listOrderHistoryPage: async (id, options) => {
      if (id !== PREVIEW_HISTORY_ORDER_ID) return mock.listOrderHistoryPage(id, options);
      const offset = Number(options?.cursor ?? 0);
      const limit = options?.limit ?? 50;
      const items = structuredClone(history.slice(offset, offset + limit));
      const hasMore = offset + items.length < history.length;
      return { items, hasMore, nextCursor: hasMore ? String(offset + items.length) : null };
    },
  };
};
