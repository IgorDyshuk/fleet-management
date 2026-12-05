import type { RealtimeBatch } from '@project-fleet/api-client';

/** Mixed batches carry no per-event relationships: a foreign vehicle does not
 * prove that their orders, users or shifts are unrelated to the open board. */
export function shouldRefreshVehicleRead(batch: RealtimeBatch, vehicleId: string) {
  if (batch.resync) return true;
  const relevant = batch.resources.filter(resource =>
    ['vehicle', 'shift', 'order', 'user', 'trip', 'driver_trip'].includes(resource.kind));
  if (relevant.some(resource => resource.kind !== 'vehicle')) return true;
  return relevant.some(resource => resource.id === vehicleId);
}
