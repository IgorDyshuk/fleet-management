import { useCallback, useEffect, useMemo } from 'react';

import { useFleet } from '@/state/FleetProvider';
import { useOrders } from '@/state/OrdersProvider';

import {
  createLogistVehicleResourceItems,
  getLogistResourcesSummary,
} from './logistResourcesModel';

/** Connects the existing fleet and order services to the resources read model. */
export function useLogistResources() {
  const {
    error: fleetError,
    isBusy: fleetIsBusy,
    isReady: fleetIsReady,
    refresh: refreshFleet,
    shifts,
    users,
    vehicles,
  } = useFleet();
  const {
    ensureLoaded,
    error: ordersError,
    orderIds,
    ordersById,
    refresh: refreshOrders,
    status: ordersStatus,
  } = useOrders();

  useEffect(() => {
    void ensureLoaded();
  }, [ensureLoaded]);

  const items = useMemo(
    () => createLogistVehicleResourceItems({
      orders: orderIds.map((id) => ordersById[id]),
      shifts,
      users,
      vehicles,
    }),
    [orderIds, ordersById, shifts, users, vehicles],
  );
  const summary = useMemo(() => getLogistResourcesSummary(items), [items]);
  const refresh = useCallback(
    async () => {
      await Promise.all([refreshFleet(), refreshOrders()]);
    },
    [refreshFleet, refreshOrders],
  );

  return {
    error: fleetError ?? ordersError,
    isInitialLoading: (!fleetIsReady || ordersStatus === 'idle' || ordersStatus === 'loading')
      && items.length === 0,
    isRefreshing: fleetIsBusy || ordersStatus === 'refreshing',
    items,
    refresh,
    summary,
  };
}
