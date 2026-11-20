import { getOrderPollingDelay } from '../../../../fleet-mobile/src/state/OrderDetailRefreshQueue.ts';

/** Mobile dispatcher uses the same two-second foreground interval. */
export const DISPATCHER_POLL_INTERVAL_MS = 2_000;

export function startPolling<T>({ load, onSuccess, onError, intervalMs, visible,
  setTimer = setTimeout, clearTimer = clearTimeout,
}: {
  load: () => Promise<T>;
  onSuccess: (data: T) => void;
  onError: (error: unknown) => void;
  intervalMs: number;
  visible: () => boolean;
  setTimer?: typeof setTimeout;
  clearTimer?: typeof clearTimeout;
}) {
  let active = true;
  let pending = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => { if (timer !== undefined) clearTimer(timer); timer = undefined; };
  const refresh = async () => {
    clear();
    if (!active || pending || !visible()) return;
    pending = true;
    try {
      const data = await load();
      if (active) { failures = 0; onSuccess(data); }
    } catch (error) {
      if (active) { failures += 1; onError(error); }
    } finally {
      pending = false;
      if (active && intervalMs > 0 && visible()) {
        timer = setTimer(() => { void refresh(); }, getOrderPollingDelay(intervalMs, failures));
      }
    }
  };
  void refresh();
  return {
    refresh: () => { void refresh(); },
    pause: clear,
    stop: () => { active = false; clear(); },
  };
}
