import type { RealtimeBatch } from '@project-fleet/api-client';

type RealtimeSource = {
  subscribe(listener: (batch: RealtimeBatch) => void | Promise<void>): () => void;
};

/** Load immediately; readiness reconciles any changes made before subscription. */
export function startRealtimeResource<T>({ realtime, load, apply, matches, onSuccess, onError, visible }: {
  realtime: RealtimeSource;
  load: () => Promise<T>;
  apply?: (current: T, batch: RealtimeBatch) => Promise<T>;
  matches?: (batch: RealtimeBatch) => boolean;
  onSuccess: (data: T) => void;
  onError: (error: unknown) => void;
  visible: () => boolean;
}) {
  let active = true;
  let current: T | undefined;
  let tail = Promise.resolve();
  let initialQueued = true;
  const read = (batch?: RealtimeBatch, initial = false) => {
    // An already-started pre-ready request cannot replace a fresh resync.
    const operation = tail.then(async () => {
      if (initial) initialQueued = false;
      if (!active || !visible()) return;
      try {
        const data = batch && !batch.resync && apply && current !== undefined
          ? await apply(current, batch) : await load();
        if (active) { current = data; onSuccess(data); }
      } catch (error) {
        if (active) onError(error);
        throw error;
      }
    });
    tail = operation.catch(() => {});
    return operation;
  };
  const initialRead = read(undefined, true);
  const unsubscribe = realtime.subscribe(batch => {
    if (!active || !visible() || (!batch.resync && matches && !matches(batch))) return;
    // Safe to share only if the initial REST read has not started yet.
    if (batch.resync && initialQueued) return initialRead;
    return read(batch);
  });
  void initialRead.catch(() => {});
  return { stop: () => { active = false; unsubscribe(); } };
}
