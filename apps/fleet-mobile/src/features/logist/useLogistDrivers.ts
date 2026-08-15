import { useCallback, useMemo } from 'react';

import { useAdminUsers } from '../admin/useAdminUsers';
import { useAdminVehicles } from '../admin/useAdminVehicles';
import { useAppServices } from '../../state/AppServicesProvider';
import {
  createLogistDriverResourceItems,
  getLogistDriversSummary,
} from './logistDriversModel';

const DRIVER_QUERY = {
  query: '',
  role: 'driver',
  status: 'all',
} as const;

const ALL_VEHICLES_QUERY = { status: 'all' } as const;

export function useLogistDrivers() {
  const { adminUsersService, adminVehiclesService } = useAppServices();
  const usersState = useAdminUsers(adminUsersService, DRIVER_QUERY);
  const vehiclesState = useAdminVehicles(
    adminVehiclesService,
    ALL_VEHICLES_QUERY,
  );
  const refreshUsers = usersState.refresh;
  const refreshVehicles = vehiclesState.refresh;
  const items = useMemo(
    () =>
      createLogistDriverResourceItems({
        users: usersState.users,
        vehicles: vehiclesState.vehicles,
      }),
    [usersState.users, vehiclesState.vehicles],
  );
  const summary = useMemo(() => getLogistDriversSummary(items), [items]);
  const refresh = useCallback(
    async () => {
      await Promise.all([refreshUsers(), refreshVehicles()]);
    },
    [refreshUsers, refreshVehicles],
  );
  const error = usersState.error ?? vehiclesState.error;
  const isInitialLoading =
    items.length === 0 &&
    (usersState.status === 'idle' ||
      usersState.status === 'loading' ||
      vehiclesState.status === 'idle' ||
      vehiclesState.status === 'loading');
  const isRefreshing =
    usersState.status === 'refreshing' ||
    vehiclesState.status === 'refreshing';

  return useMemo(
    () => ({
      error,
      isInitialLoading,
      isRefreshing,
      items,
      refresh,
      summary,
    }),
    [error, isInitialLoading, isRefreshing, items, refresh, summary],
  );
}
