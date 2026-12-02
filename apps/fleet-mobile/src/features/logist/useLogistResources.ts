import { useCallback, useEffect, useMemo } from 'react';

import { useAdminVehicles } from '@/features/admin/useAdminVehicles';
import { useAppServices } from '@/state/AppServicesProvider';
import { useOrders } from '@/state/OrdersProvider';

import {
  createLogistVehicleResourceItemsFromAdminVehicles,
  getLogistResourcesSummary,
} from './logistResourcesModel';

const ALL_VEHICLES_QUERY = { status: 'all' } as const;

/**
 * Connects the board-focused resources read model to management vehicle
 * projections and OrdersStore. This is intentionally separate from the
 * driver-only FleetProvider bootstrap, so an HTTP logist session can load the
 * same board state without calling a driver endpoint.
 */
export function useLogistResources(reloadKey = 0) {
  const { logistVehiclesService } = useAppServices();
  const vehiclesState = useAdminVehicles(
    logistVehiclesService,
    ALL_VEHICLES_QUERY,
    reloadKey,
  );
  const {
    ensureLoaded,
    error: ordersError,
    orderIds,
    ordersById,
    refresh: refreshOrders,
    status: ordersStatus,
  } = useOrders();
  const refreshVehicles = vehiclesState.refresh;

  useEffect(() => {
    void ensureLoaded();
  }, [ensureLoaded]);

  const items = useMemo(
    () => createLogistVehicleResourceItemsFromAdminVehicles({
      orders: orderIds.map((id) => ordersById[id]),
      vehicles: vehiclesState.vehicles,
    }),
    [orderIds, ordersById, vehiclesState.vehicles],
  );
  const summary = useMemo(() => getLogistResourcesSummary(items), [items]);
  const refresh = useCallback(
    async () => {
      await Promise.all([refreshVehicles(), refreshOrders()]);
    },
    [refreshOrders, refreshVehicles],
  );

  return {
    error: vehiclesState.error ?? ordersError,
    isInitialLoading: (
      vehiclesState.status === 'idle'
      || vehiclesState.status === 'loading'
      || ordersStatus === 'idle'
      || ordersStatus === 'loading'
    )
      && items.length === 0,
    isRefreshing: vehiclesState.status === 'refreshing' || ordersStatus === 'refreshing',
    items,
    refresh,
    summary,
    vehiclesState,
  };
}
