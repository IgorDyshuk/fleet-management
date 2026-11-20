import { MockOrdersService } from '../../../../fleet-mobile/src/services/orders/mockOrdersService.ts';
import { createPreviewOrderFixtures } from './previewOrderFixtures.ts';
import { createPreviewHistory, PREVIEW_HISTORY_ORDER_ID } from './previewHistoryFixtures.ts';
import type { OrderHistoryEntry, OrdersService } from './domain';

// Lists and details receive read capabilities only. Creation has a separate
// local mock capability; this preview never creates an HTTP transport.
export type DispatcherReadService = Pick<OrdersService,
  'listOperationalOrders' | 'listTerminalOrdersPage' | 'getOrder' | 'listOrderHistoryPage'>;

export type DispatcherCreateService = Pick<OrdersService, 'listOperationTypes' | 'createOrder'>;

export type DispatcherEditService = Pick<OrdersService, 'listOperationTypes' | 'getOrder' | 'updateOrder'>;

export const createDispatcherServices = (actor?: OrderHistoryEntry['actor']): { read: DispatcherReadService; create: DispatcherCreateService; edit: DispatcherEditService } => {
  const fixtures = createPreviewOrderFixtures();
  const mock = new MockOrdersService({ orders: fixtures, actor });
  const history = createPreviewHistory(fixtures.find((order) => order.id === PREVIEW_HISTORY_ORDER_ID)!);
  // The visual history is a separate fixture. Translate its version offset at
  // the adapter boundary so real local edits still use the mock's concurrency check.
  const baseVersion = mock.getOrder(PREVIEW_HISTORY_ORDER_ID).then((order) => order.version ?? 1);
  const offset = async () => history.length - await baseVersion;
  const present = async (order: Awaited<ReturnType<OrdersService['getOrder']>>) => order.id === PREVIEW_HISTORY_ORDER_ID
    ? { ...order, version: (order.version ?? 1) + await offset() } : order;
  const read: DispatcherReadService = {
    listOperationalOrders: async (options) => {
      const preview = await present(await mock.getOrder(PREVIEW_HISTORY_ORDER_ID));
      return (await mock.listOperationalOrders(options)).map((order) => order.id === PREVIEW_HISTORY_ORDER_ID
        ? { ...order, version: preview.version } : order);
    },
    listTerminalOrdersPage: (options) => mock.listTerminalOrdersPage(options),
    getOrder: async (id) => present(await mock.getOrder(id)),
    listOrderHistoryPage: async (id, options) => {
      if (id !== PREVIEW_HISTORY_ORDER_ID) return mock.listOrderHistoryPage(id, options);
      const offset = Number(options?.cursor ?? 0);
      const limit = options?.limit ?? 50;
      const native = await mock.listOrderHistoryPage(id, { limit: 1000 });
      const delta = history.length - await baseVersion;
      const additions = native.items.filter((entry) => (entry.versionAfter ?? entry.version ?? 0) > history.length - delta)
        .map((entry) => ({ ...entry, version: (entry.version ?? 1) + delta, versionBefore: (entry.versionBefore ?? 0) + delta, versionAfter: (entry.versionAfter ?? entry.version ?? 1) + delta }));
      const combined = [...additions, ...history];
      const items = structuredClone(combined.slice(offset, offset + limit));
      const hasMore = offset + items.length < combined.length;
      return { items, hasMore, nextCursor: hasMore ? String(offset + items.length) : null };
    },
  };
  return {
    read,
    edit: {
      listOperationTypes: () => mock.listOperationTypes(),
      getOrder: read.getOrder,
      updateOrder: async (id, input) => present(await mock.updateOrder(id, id === PREVIEW_HISTORY_ORDER_ID
        ? { ...input, expectedVersion: input.expectedVersion - await offset() } : input)),
    },
    create: {
      listOperationTypes: () => mock.listOperationTypes(),
      createOrder: (input) => mock.createOrder(input),
    },
  };
};

/** Preserve the read-only capability boundary for lists and detail views. */
export const createReadOnlyOrders = (): DispatcherReadService => createDispatcherServices().read;
