import { useFocusEffect } from 'expo-router';
import { useCallback, useContext, useState } from 'react';
import { AppState } from 'react-native';

import { ReadViewActivityContext } from '@/state/ReadViewActivity';

import { startAdminOverdueClock } from './adminPickupOverdue';

export function useAdminOverdueNow(enabled: boolean, scheduledAt: string | null) {
  const viewActive = useContext(ReadViewActivityContext);
  const [now, setNow] = useState(Date.now);
  useFocusEffect(useCallback(() => {
    if (!enabled || !viewActive) return;
    let stop: (() => void) | undefined;
    const sync = () => {
      stop?.();
      stop = undefined;
      if (AppState.currentState === 'active') {
        stop = startAdminOverdueClock(setNow, scheduledAt);
      }
    };
    sync();
    const subscription = AppState.addEventListener('change', sync);
    return () => {
      stop?.();
      subscription.remove();
    };
  }, [enabled, scheduledAt, viewActive]));
  return now;
}
