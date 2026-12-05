import type { RealtimeBatch } from '@project-fleet/api-client';
import { useCallback, useEffect, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { useAppServices } from './AppServicesProvider';
import { useDeferredViewRefresh } from './ReadViewActivity';

/** Focused read views resync only when their resource is invalidated. */
export function useRealtimeInvalidation(kinds: string, refresh: () => void | Promise<unknown>, id?: string, shouldRefresh?: (batch: RealtimeBatch) => boolean) {
  const { realtime } = useAppServices();
  const invalidate = useDeferredViewRefresh(refresh);
  const refreshRef = useRef(invalidate);
  const predicateRef = useRef(shouldRefresh);
  useEffect(() => { refreshRef.current = invalidate; }, [invalidate]);
  useEffect(() => { predicateRef.current = shouldRefresh; }, [shouldRefresh]);
  useFocusEffect(useCallback(() => {
    if (!realtime) return;
    return realtime.subscribe(async (batch) => {
      if (batch.resync || (batch.resources.some((resource) => kinds.split(',').includes(resource.kind) && (!id || resource.id === id))
        && (!predicateRef.current || predicateRef.current(batch)))) await refreshRef.current();
    });
  }, [realtime, kinds, id]));
}
