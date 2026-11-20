import { useEffect, useState } from 'react';
import { startPolling } from './polling';

type Resource<T> = (
  | { key: string; status: 'loading'; data?: never; error?: never }
  | { key: string; status: 'success'; data: T; error?: never }
  | { key: string; status: 'error'; data?: never; error: unknown }
) & { refreshError?: unknown };

/** Ignore stale responses and preserve displayed data during background reads. */
export function useResource<T>(key: string, load: () => Promise<T>, intervalMs = 0, enabled = true): Resource<T> {
  const [result, setResult] = useState<Resource<T>>({ key, status: 'loading' });
  useEffect(() => {
    if (!enabled) return;
    const polling = startPolling({
      load, intervalMs,
      visible: () => document.visibilityState !== 'hidden',
      onSuccess: (data) => setResult({ key, status: 'success', data }),
      onError: (error) => setResult((current) =>
        current.key === key && current.status === 'success'
          ? { ...current, refreshError: error }
          : { key, status: 'error', error }),
    });
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') polling.pause();
      else polling.refresh();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', polling.refresh);
    return () => {
      polling.stop();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', polling.refresh);
    };
  }, [key, load, intervalMs, enabled]);
  return result.key === key ? result : { key, status: 'loading' };
}
