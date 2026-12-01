import type { DispatcherReadService } from './readOnlyOrders';

export type ArchiveStatus = 'completed' | 'cancelled';
export type ArchiveCounts = Record<ArchiveStatus, number | null>;

/** Archive pages own their totals; the operational read never fetches counters. */
export async function loadOperationalOrderList(service: DispatcherReadService) {
  return { orders: await service.listOperationalOrders() };
}

export function sumOrderCounts(operational: number | undefined, archives: ArchiveCounts): number | null {
  if (operational === undefined || archives.completed === null || archives.cancelled === null) return null;
  return operational + archives.completed + archives.cancelled;
}
