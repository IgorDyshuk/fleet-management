import { useCallback, useEffect, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { useAppServices } from './AppServicesProvider';

/** Focused read views resync only when their resource is invalidated. */
export function useRealtimeInvalidation(kinds: string, refresh: () => void | Promise<unknown>, id?: string) {
  const { realtime } = useAppServices();
  const refreshRef = useRef(refresh);
  useEffect(() => { refreshRef.current = refresh; }, [refresh]);
  useFocusEffect(useCallback(() => {
    if (!realtime) return;
    return realtime.subscribe(async (batch) => {
      if (batch.resync || batch.resources.some((resource) => kinds.split(',').includes(resource.kind) && (!id || resource.id === id))) await refreshRef.current();
    });
  }, [realtime, kinds, id]));
}
