import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import type { AdminVehiclesService } from '@/features/admin/adminVehiclesModel';
import { VehicleHistoryStore } from '@/features/admin/VehicleHistoryStore';
import { useAppServices } from './AppServicesProvider';
import { useAuth } from './AuthProvider';

const Context = createContext<WeakMap<AdminVehiclesService, VehicleHistoryStore> | null>(null);

export function VehicleHistoryProvider({ children }: { children: ReactNode }) {
  const { currentUser } = useAuth();
  return <SessionVehicleHistoryProvider key={JSON.stringify([currentUser?.id, currentUser?.role])}>
    {children}
  </SessionVehicleHistoryProvider>;
}

function SessionVehicleHistoryProvider({ children }: { children: ReactNode }) {
  const { adminVehiclesService, logistVehiclesService, realtime } = useAppServices();
  const [stores] = useState(() => new WeakMap<AdminVehiclesService, VehicleHistoryStore>());
  useEffect(() => {
    const invalidate = (id?: string) => {
      for (const service of new Set([adminVehiclesService, logistVehiclesService])) stores.get(service)?.invalidate(id);
    };
    const unsubscribe = realtime?.subscribe((batch) => {
      // Shift/order/user events do not reliably identify their vehicle. Keep those
      // invalidations conservative; a vehicle-only event can target one board.
      if (batch.resync || batch.resources.some(item => ['shift', 'order', 'user'].includes(item.kind))) invalidate();
      else for (const item of batch.resources) if (item.kind === 'vehicle') invalidate(item.id);
    });
    const subscription = AppState.addEventListener('change', state => {
      const foreground = state !== 'background' && state !== 'inactive';
      for (const service of new Set([adminVehiclesService, logistVehiclesService])) stores.get(service)?.setForeground(foreground);
      invalidate();
    });
    return () => { unsubscribe?.(); subscription.remove(); };
  }, [adminVehiclesService, logistVehiclesService, realtime, stores]);
  return <Context.Provider value={stores}>{children}</Context.Provider>;
}

export function useVehicleHistoryStore(service: AdminVehiclesService) {
  const stores = useContext(Context);
  if (!stores) throw new Error('VehicleHistoryProvider is required.');
  let store = stores.get(service);
  if (!store) {
    store = new VehicleHistoryStore(service);
    store.setForeground(AppState.currentState !== 'background' && AppState.currentState !== 'inactive');
    stores.set(service, store);
  }
  return store;
}
