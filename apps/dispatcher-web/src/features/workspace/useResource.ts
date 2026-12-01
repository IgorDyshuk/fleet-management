import { useContext, useEffect, useState } from 'react';
import type { RealtimeBatch } from '@project-fleet/api-client';
import { RealtimeContext } from './RealtimeContext';
import { startPolling } from './polling';
import { startRealtimeResource } from './realtimeResource';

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
    const success = (data: T) => { if (active) setResult({ key, status: 'success', data }); };
    const onError = (error: unknown) => {
      if (active) setResult((current) =>
        current.key === key && current.status === 'success'
          ? { ...current, refreshError: error }
          : { key, status: 'error', error });
    };
    const live = realtime ? startRealtimeResource({
      realtime, load, apply, onSuccess: success, onError,
      matches: batch => batch.resources.some(resource => resource.kind === kind && (!id || resource.id === id)),
      visible: () => document.visibilityState !== 'hidden',
    }) : null;
    const polling = !realtime ? startPolling({
      load, intervalMs,
      visible: () => document.visibilityState !== 'hidden',
      onSuccess: success,
      onError,
    }) : null;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') polling?.pause();
      else polling?.refresh();
    };
    document.addEventListener('visibilitychange', onVisibility);
    if (polling) window.addEventListener('focus', polling.refresh);
    return () => {
      active = false; live?.stop();
      polling?.stop();
      document.removeEventListener('visibilitychange', onVisibility);
      if (polling) window.removeEventListener('focus', polling.refresh);
    };
  }, [key, load, intervalMs, enabled, realtime, id, kind, apply]);
  return result.key === key ? result : { key, status: 'loading' };
}
