import type {
  OrderListItem,
  OrdersService,
  TerminalOrderStatus,
} from '@/services/orders/ordersModel';

export type OrderArchiveStatus =
  | 'idle'
  | 'loading'
  | 'refreshing'
  | 'loading_more'
  | 'success'
  | 'error';

export interface OrderArchiveEntry {
  error: Error | null;
  hasMore: boolean;
  items: readonly OrderListItem[];
  nextCursor: string | null;
  pageSize: number;
  stale: boolean;
  status: OrderArchiveStatus;
  totalCount: number;
}

const normalizeSearch = (search = '') => search.trim().toLocaleLowerCase('uk-UA');

const cacheKey = (status: TerminalOrderStatus, search = '') =>
  `${status}:${normalizeSearch(search)}`;

const matchesSearch = (order: OrderListItem, search: string) => {
  const query = normalizeSearch(search);
  if (!query) return true;
  return [
    order.orderNumber,
    order.customerName,
    order.pickupAddress,
    order.destinationAddress,
  ].some((value) => value?.toLocaleLowerCase('uk-UA').includes(query));
};

const sortTerminal = (items: readonly OrderListItem[]) => [...items].sort((left, right) => {
  const byUpdatedAt = Date.parse(right.updatedAt ?? right.createdAt)
    - Date.parse(left.updatedAt ?? left.createdAt);
  return byUpdatedAt || right.id.localeCompare(left.id);
});

const emptyEntry = (): OrderArchiveEntry => ({
  error: null,
  hasMore: false,
  items: [],
  nextCursor: null,
  pageSize: 0,
  stale: false,
  status: 'idle',
  totalCount: 0,
});

const toError = (cause: unknown) =>
  cause instanceof Error ? cause : new Error('Unknown order archive error');

export class OrderArchiveStore {
  private active = true;

  private readonly controllers = new Map<string, AbortController>();

  private readonly emptyEntries = new Map<string, OrderArchiveEntry>();

  private readonly entries = new Map<string, OrderArchiveEntry>();

  private epoch = 0;

  private readonly inFlight = new Map<string, Promise<void>>();

  private readonly listeners = new Set<() => void>();

  private readonly service: OrdersService;

  constructor(service: OrdersService) {
    this.service = service;
  }

  activate() {
    this.active = true;
  }

  deactivate() {
    this.active = false;
    this.epoch += 1;
    for (const controller of this.controllers.values()) controller.abort();
    this.controllers.clear();
    this.inFlight.clear();
    this.entries.clear();
    this.emptyEntries.clear();
    this.publish();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getEntry = (status: TerminalOrderStatus, search = '') => {
    const key = cacheKey(status, search);
    const entry = this.entries.get(key);
    if (entry) return entry;
    let fallback = this.emptyEntries.get(key);
    if (!fallback) {
      fallback = emptyEntry();
      this.emptyEntries.set(key, fallback);
    }
    return fallback;
  };

  ensureLoaded(status: TerminalOrderStatus, search = '', limit = 50) {
    const key = cacheKey(status, search);
    const entry = this.getEntry(status, search);
    const existing = this.inFlight.get(key);
    if (existing && entry.pageSize < limit) {
      return existing.then(() => {
        const current = this.getEntry(status, search);
        if (current.status !== 'error' && current.pageSize < limit) {
          return this.loadFirst(status, search, limit, false);
        }
        return undefined;
      });
    }
    if (
      entry.status === 'idle'
      || entry.status === 'error'
      || entry.pageSize < limit
    ) {
      return this.loadFirst(status, search, limit, false);
    }
    return Promise.resolve();
  }

  refresh(status: TerminalOrderStatus, search = '', limit = 50) {
    return this.loadFirst(status, search, limit, true);
  }

  loadMore(status: TerminalOrderStatus, search = '') {
    const key = cacheKey(status, search);
    const entry = this.getEntry(status, search);
    if (!entry.hasMore || !entry.nextCursor || entry.status === 'loading_more') {
      return Promise.resolve();
    }
    const existing = this.inFlight.get(key);
    if (existing) return existing;
    return this.runRequest(key, async (signal, epoch) => {
      this.setEntry(key, { ...entry, error: null, status: 'loading_more' });
      try {
        const page = await this.service.listTerminalOrdersPage({
          cursor: entry.nextCursor,
          limit: entry.pageSize || 50,
          search,
          signal,
          status,
        });
        if (!this.isCurrent(epoch, signal)) return;
        if (page.nextCursor && page.nextCursor === entry.nextCursor) {
          throw new Error('Сервер повторив курсор архіву замовлень.');
        }
        const byId = new Map(entry.items.map((item) => [item.id, item]));
        for (const item of page.items) byId.set(item.id, item);
        this.setEntry(key, {
          ...entry,
          error: null,
          hasMore: page.hasMore,
          items: sortTerminal([...byId.values()]),
          nextCursor: page.nextCursor,
          stale: false,
          status: 'success',
          totalCount: page.totalCount,
        });
      } catch (cause) {
        if (!this.isCurrent(epoch, signal)) return;
        this.setEntry(key, { ...entry, error: toError(cause), status: 'success' });
      }
    });
  }

  ingest(order: OrderListItem, options: { targeted?: boolean; passiveRead?: boolean } = {}) {
    if (order.status !== 'completed' && order.status !== 'cancelled') return;
    const keysToRefresh: { search: string; status: TerminalOrderStatus; limit: number }[] = [];
    for (const [key, entry] of this.entries) {
      const separator = key.indexOf(':');
      const status = key.slice(0, separator) as TerminalOrderStatus;
      const search = key.slice(separator + 1);
      const existingIndex = entry.items.findIndex((item) => item.id === order.id);
      // A detail read discovers a card; it does not prove that archive membership
      // changed. Only reconcile it when a loaded archive contains an older card.
      if (options.passiveRead && existingIndex < 0) continue;
      // An ordinary dispatcher completion cannot affect the cancelled archive
      // (and vice versa). Still reconcile a known card leaving this archive.
      if (options.targeted && status !== order.status && existingIndex < 0) continue;
      const previous = existingIndex >= 0 ? entry.items[existingIndex] : undefined;
      if ((options.targeted || options.passiveRead) && previous?.version !== undefined && order.version !== undefined && order.version <= previous.version) continue;
      if (options.passiveRead && previous?.version === undefined && order.version === undefined
        && previous?.status === order.status && previous.updatedAt === order.updatedAt) continue;
      let items = entry.items.filter((item) => item.id !== order.id);
      let totalCount = Math.max(0, entry.totalCount - (existingIndex >= 0 ? 1 : 0));
      if (status === order.status && matchesSearch(order, search)) {
        items = sortTerminal([order, ...items]);
        totalCount += 1;
      }
      this.entries.set(key, { ...entry, items, stale: true, totalCount: options.targeted ? entry.totalCount : totalCount });
      this.controllers.get(key)?.abort();
      if (entry.status !== 'idle') {
        keysToRefresh.push({ limit: Math.max(entry.pageSize, 10), search, status });
      }
    }
    if (keysToRefresh.length) this.publish();
    for (const target of keysToRefresh) {
      void this.refresh(target.status, target.search, target.limit);
    }
  }

  invalidateTerminalCaches() {
    const keysToRefresh: { search: string; status: TerminalOrderStatus; limit: number }[] = [];
    for (const [key, entry] of this.entries) {
      const separator = key.indexOf(':');
      const status = key.slice(0, separator) as TerminalOrderStatus;
      const search = key.slice(separator + 1);
      this.entries.set(key, { ...entry, stale: true });
      this.controllers.get(key)?.abort();
      if (entry.status !== 'idle') {
        keysToRefresh.push({ limit: Math.max(entry.pageSize, 10), search, status });
      }
    }
    this.publish();
    for (const target of keysToRefresh) {
      void this.refresh(target.status, target.search, target.limit);
    }
  }

  private loadFirst(
    status: TerminalOrderStatus,
    search: string,
    limit: number,
    refreshing: boolean,
  ): Promise<void> {
    const key = cacheKey(status, search);
    const existing = this.inFlight.get(key);
    if (existing) {
      if (!refreshing) return existing;
      const epoch = this.epoch;
      return existing.then(() => {
        if (!this.active || this.epoch !== epoch) return;
        return this.loadFirst(status, search, limit, false);
      });
    }
    const previous = this.getEntry(status, search);
    const pageSize = Math.min(Math.max(limit, 1), 100);
    return this.runRequest(key, async (signal, epoch) => {
      this.setEntry(key, {
        ...previous,
        error: null,
        pageSize,
        status: refreshing && previous.items.length > 0 ? 'refreshing' : 'loading',
      });
      try {
        const page = await this.service.listTerminalOrdersPage({
          limit: pageSize,
          search,
          signal,
          status,
        });
        if (!this.isCurrent(epoch, signal)) return;
        const byId = new Map(page.items.map((item) => [item.id, item]));
        this.setEntry(key, {
          error: null,
          hasMore: page.hasMore,
          items: sortTerminal([...byId.values()]),
          nextCursor: page.nextCursor,
          pageSize,
          stale: false,
          status: 'success',
          totalCount: page.totalCount,
        });
      } catch (cause) {
        if (!this.isCurrent(epoch, signal)) return;
        this.setEntry(key, {
          ...previous,
          error: toError(cause),
          pageSize,
          stale: previous.items.length > 0,
          status: previous.items.length > 0 ? 'success' : 'error',
        });
      }
    });
  }

  private runRequest(
    key: string,
    operation: (signal: AbortSignal, epoch: number) => Promise<void>,
  ) {
    if (!this.active) return Promise.resolve();
    const epoch = this.epoch;
    const controller = new AbortController();
    this.controllers.set(key, controller);
    const request = operation(controller.signal, epoch).finally(() => {
      if (this.inFlight.get(key) === request) this.inFlight.delete(key);
      if (this.controllers.get(key) === controller) this.controllers.delete(key);
    });
    this.inFlight.set(key, request);
    return request;
  }

  private isCurrent(epoch: number, signal: AbortSignal) {
    return this.active && this.epoch === epoch && !signal.aborted;
  }

  private setEntry(key: string, entry: OrderArchiveEntry) {
    this.entries.set(key, entry);
    this.publish();
  }

  private publish() {
    for (const listener of this.listeners) listener();
  }
}
