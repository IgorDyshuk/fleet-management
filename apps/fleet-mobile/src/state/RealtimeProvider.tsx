import { type ReactNode, useEffect } from 'react';
import { AppState } from 'react-native';
import { useAppServices } from './AppServicesProvider';
import { useAuth } from './AuthProvider';

/** One socket per authenticated foreground session, shared by every role. */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { realtime } = useAppServices();
  const { currentUser, completeExternalSignOut } = useAuth();
  useEffect(() => {
    if (!realtime || !currentUser?.id) return;
    const unsubscribeStatus = __DEV__ ? realtime.subscribeStatus(() => {
      console.info('[Fleet realtime]', realtime.getStatus());
    }) : () => {};
    const unsubscribeEvents = __DEV__ ? realtime.subscribe((batch) => {
      console.info('[Fleet realtime]', batch.resync ? 'events.ready / resync' : 'resource.changed', batch.types.join(','));
    }) : () => {};
    if (__DEV__) console.info('[Fleet realtime]', realtime.getStatus());
    const unsubscribe = realtime.subscribeAuthError(() => { void completeExternalSignOut(); });
    const synchronize = () => {
      if (AppState.currentState === 'background' || AppState.currentState === 'inactive') realtime.stop();
      else realtime.start();
    };
    synchronize();
    const subscription = AppState.addEventListener('change', synchronize);
    return () => { subscription.remove(); unsubscribe(); unsubscribeStatus(); unsubscribeEvents(); realtime.stop(); };
  }, [realtime, currentUser?.id, currentUser?.role, completeExternalSignOut]);
  return children;
}
