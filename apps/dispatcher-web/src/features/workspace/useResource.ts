import { useContext, useEffect, useState } from 'react';
import type { RealtimeBatch } from '@project-fleet/api-client';
import { RealtimeContext } from './RealtimeContext';
import { startPolling } from './polling';

type Resource<T> = (
  | { key: string; status: 'loading'; data?: never; error?: never }
  | { key: string; status: 'success'; data: T; error?: never }
  | { key: string; status: 'error'; data?: never; error: unknown }
) & { refreshError?: unknown };

/** Ignore stale responses and preserve displayed data during background reads. */
export function useResource<T>(key: string, load: () => Promise<T>, intervalMs = 0, enabled = true, options: { id?: string; kind?: string; apply?: (current: T, batch: RealtimeBatch) => Promise<T> } = {}): Resource<T> {
  const realtime = useContext(RealtimeContext);
  const { id, kind = 'order', apply } = options;
  const [result, setResult] = useState<Resource<T>>({ key, status: 'loading' });
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let currentData: T | undefined;
    let initial: Promise<T> | null = null;
    const read = () => { initial = load(); return initial; };
    const success = (data: T) => { if (active) { currentData = data; setResult({ key, status: 'success', data }); } };
    const polling = startPolling({
      load: read, intervalMs: realtime ? 0 : intervalMs,
      visible: () => document.visibilityState !== 'hidden',
      onSuccess: success,
      onError: (error) => setResult((current) =>
        current.key === key && current.status === 'success'
          ? { ...current, refreshError: error }
          : { key, status: 'error', error }),
    });
    const unsubscribe = realtime?.subscribe(async (batch) => {
      if (!active || document.visibilityState === 'hidden' || (!batch.resync && !batch.resources.some((resource) => resource.kind === kind && (!id || resource.id === id)))) return;
      if (initial) await initial.catch(() => {});
      if (!active) return;
      try { success(!batch.resync && apply && currentData !== undefined ? await apply(currentData, batch) : await load()); }
      catch (error) {
        if (active) setResult((current) => current.key === key && current.status === 'success' ? { ...current, refreshError: error } : { key, status: 'error', error });
        throw error;
      }
    });
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') polling.pause();
      else if (!realtime) polling.refresh();
    };
    document.addEventListener('visibilitychange', onVisibility);
    if (!realtime) window.addEventListener('focus', polling.refresh);
    return () => {
      active = false; unsubscribe?.();
      polling.stop();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', polling.refresh);
    };
  }, [key, load, intervalMs, enabled, realtime, id, kind, apply]);
  return result.key === key ? result : { key, status: 'loading' };
}
