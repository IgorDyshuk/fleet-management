import type { DriverTrip } from '@project-fleet/shared';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { getUrgentCountdownFrame } from './urgentCountdownClock';

/** One clock owns both the displayed seconds and the audible ticks. */
export function useUrgentCountdown(trip: DriverTrip | null) {
  const tripId = trip?.id ?? null;
  const expiresAt = trip?.confirmationExpiresAt ?? null;
  const [frame, setFrame] = useState<{
    tripId: string | null; expiresAt: string | null; secondsLeft: number;
  } | null>(null);
  useEffect(() => {
    const deadlineAt = tripId ? Date.parse(expiresAt ?? '') || Date.now() + 10_000 : 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      clearTimeout(timer);
      const next = getUrgentCountdownFrame(deadlineAt, Date.now());
      setFrame({ tripId, expiresAt, secondsLeft: next.secondsLeft });
      if (next.nextTickInMs !== null && AppState.currentState === 'active') {
        timer = setTimeout(update, next.nextTickInMs);
      }
    };
    update();
    const subscription = AppState.addEventListener('change', update);
    return () => { clearTimeout(timer); subscription.remove(); };
  }, [tripId, expiresAt]);
  return frame?.tripId === tripId && frame?.expiresAt === expiresAt ? frame.secondsLeft : null;
}
