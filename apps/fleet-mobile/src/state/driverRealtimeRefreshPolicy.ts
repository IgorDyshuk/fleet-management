import type { RealtimeBatch, RealtimeResource } from '@project-fleet/api-client';

const planKinds = new Set(['order', 'driver_trip', 'trip', 'assignment']);

/** Non-plan resources may be reused only when their event version is already in the snapshot. */
export function canRefreshDriverPlan(batch: RealtimeBatch, known: readonly RealtimeResource[]) {
  if (batch.resync || !batch.resources.some(resource => planKinds.has(resource.kind))) return false;
  const versions = new Map(known.map(resource => [`${resource.kind}:${resource.id}`, resource.version ?? 0]));
  return batch.resources.every(resource => planKinds.has(resource.kind)
    || (resource.version !== undefined && (versions.get(`${resource.kind}:${resource.id}`) ?? 0) >= resource.version));
}
