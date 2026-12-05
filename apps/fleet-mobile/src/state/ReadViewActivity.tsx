import { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { DeferredViewRefresh } from './DeferredViewRefresh';

// Outside the admin pager, existing screens keep their normal behaviour.
export const ReadViewActivityContext = createContext(true);

export function useDeferredViewRefresh(refresh: () => void | Promise<unknown>, activeOverride?: boolean) {
  const inheritedActive = useContext(ReadViewActivityContext);
  const active = activeOverride ?? inheritedActive;
  const gateRef = useRef(new DeferredViewRefresh());
  const refreshRef = useRef(refresh);
  useEffect(() => { refreshRef.current = refresh; }, [refresh]);
  useFocusEffect(useCallback(() => {
    const gate = gateRef.current;
    gate.setActive(active);
    // Read hooks retain their ordinary error state and retry controls.
    void gate.flush(() => refreshRef.current()).catch(() => undefined);
    return () => gate.setActive(false);
  }, [active]));
  return useCallback(() => gateRef.current.invalidate(() => refreshRef.current()), []);
}
