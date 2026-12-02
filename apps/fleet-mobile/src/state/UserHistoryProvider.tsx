import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import type { AdminUsersService } from '@/features/admin/adminUsersModel';
import { UserHistoryStore } from '@/features/admin/UserHistoryStore';
import { useAppServices } from './AppServicesProvider';
import { useAuth } from './AuthProvider';

const Context = createContext<WeakMap<AdminUsersService, UserHistoryStore> | null>(null);

export function UserHistoryProvider({ children }: { children: ReactNode }) {
  const { currentUser } = useAuth();
  return <SessionUserHistoryProvider key={JSON.stringify([currentUser?.id, currentUser?.role])}>
    {children}
  </SessionUserHistoryProvider>;
}

function SessionUserHistoryProvider({ children }: { children: ReactNode }) {
  const { adminUsersService, logistUsersService, realtime } = useAppServices();
  const [stores] = useState(() => new WeakMap<AdminUsersService, UserHistoryStore>());
  useEffect(() => {
    const invalidate = (id?: string, profile = false) => {
      for (const service of new Set([adminUsersService, logistUsersService])) stores.get(service)?.invalidate(id, profile);
    };
    const unsubscribe = realtime?.subscribe((batch) => {
      if (batch.resync) invalidate(undefined, true);
      else {
        // Shift/order/vehicle events may change activity without naming a user.
        if (batch.resources.some(item => ['shift', 'order', 'vehicle', 'driver_trip', 'trip'].includes(item.kind))) {
          invalidate(undefined, batch.resources.some(item => item.kind === 'user'));
        } else for (const item of batch.resources) if (item.kind === 'user') invalidate(item.id, true);
      }
    });
    const subscription = AppState.addEventListener('change', state => {
      const foreground = state !== 'background' && state !== 'inactive';
      for (const service of new Set([adminUsersService, logistUsersService])) stores.get(service)?.setForeground(foreground);
      invalidate(undefined, true);
    });
    return () => { unsubscribe?.(); subscription.remove(); };
  }, [adminUsersService, logistUsersService, realtime, stores]);
  return <Context.Provider value={stores}>{children}</Context.Provider>;
}

export function useUserHistoryStore(service: AdminUsersService) {
  const stores = useContext(Context);
  if (!stores) throw new Error('UserHistoryProvider is required.');
  let store = stores.get(service);
  if (!store) {
    store = new UserHistoryStore(service);
    store.setForeground(AppState.currentState !== 'background' && AppState.currentState !== 'inactive');
    stores.set(service, store);
  }
  return store;
}
