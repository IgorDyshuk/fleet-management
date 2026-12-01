import { ApiError, type RealtimeBatch } from '@project-fleet/api-client';
import type { OrderDetail, OrderListItem } from './domain';
import type { DispatcherReadService } from './readOnlyOrders';
import type { ArchiveStatus } from './orderListSummary';

export type OrderChange = { id: string; order: OrderDetail | null; missingError?: ApiError };
export type ArchivePagination = { generation: number; items: OrderListItem[]; nextCursor: string | null; hasMore: boolean };

export function currentArchivePagination(generation: number | undefined, pagination: ArchivePagination | null) {
  return pagination?.generation === generation ? pagination : null;
}

export function appendArchivePage(current: ArchivePagination | null, page: Omit<ArchivePagination, 'generation'>, requestedGeneration: number, activeGeneration: number) {
  if (requestedGeneration !== activeGeneration) return current;
  return { generation: requestedGeneration,
    items: [...(currentArchivePagination(requestedGeneration, current)?.items ?? []), ...page.items],
    nextCursor: page.nextCursor, hasMore: page.hasMore };
}

const batches = new WeakMap<DispatcherReadService, WeakMap<RealtimeBatch, Promise<OrderChange[]>>>();

/** One canonical read per changed ID and batch, shared even by delayed consumers. */
export function readOrderChanges(service: DispatcherReadService, batch: RealtimeBatch): Promise<OrderChange[]> {
  let cache = batches.get(service);
  if (!cache) { cache = new WeakMap(); batches.set(service, cache); }
  const existing = cache.get(batch);
  if (existing) return existing;
  const ids = [...new Set(batch.resources.filter(resource => resource.kind === 'order').map(resource => resource.id))];
  const read = async () => {
    const results: OrderChange[] = new Array(ids.length);
    let index = 0;
    let failed = false;
    const workers = await Promise.allSettled([0, 1].map(async () => {
      while (!failed && index < ids.length) {
        const position = index++;
        const id = ids[position];
        try { results[position] = { id, order: await service.getOrder(id) }; }
        catch (error) {
          if (!(error instanceof ApiError) || error.kind !== 'not_found') { failed = true; throw error; }
          results[position] = { id, order: null, missingError: error };
        }
      }
    }));
    const rejected = workers.find(worker => worker.status === 'rejected');
    if (rejected) throw rejected.reason;
    return results;
  };
  const request = read().catch(error => { cache.delete(batch); throw error; });
  cache.set(batch, request);
  return request;
}

export function patchOperationalOrders(current: readonly OrderListItem[], changes: readonly OrderChange[]) {
  const orders = new Map(current.map(order => [order.id, order]));
  for (const { id, order } of changes) {
    const previous = orders.get(id);
    if (order && previous && order.version !== undefined && previous.version !== undefined && order.version < previous.version) continue;
    if (!order || order.status === 'completed' || order.status === 'cancelled') orders.delete(id);
    else orders.set(id, order);
  }
  return [...orders.values()];
}

/** Server owns archive search, ordering, totals and opaque cursors. */
export function archiveNeedsRefresh(status: ArchiveStatus, loaded: readonly OrderListItem[], changes: readonly OrderChange[]) {
  const byId = new Map(loaded.map(item => [item.id, item]));
  return changes.some(({ id, order }) => {
    // A missing canonical record has unknown prior membership: reconcile totals.
    if (!order) return true;
    const previous = byId.get(id);
    if (previous && order.version !== undefined && previous.version !== undefined && order.version <= previous.version) return false;
    return order.status === status || previous !== undefined;
  });
}

export async function readChangedOrder(service: DispatcherReadService, batch: RealtimeBatch, id: string) {
  const change = (await readOrderChanges(service, batch)).find(item => item.id === id);
  if (!change) return service.getOrder(id);
  if (change.order) return change.order;
  throw change.missingError;
}
