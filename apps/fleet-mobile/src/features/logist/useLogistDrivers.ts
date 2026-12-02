import { useMemo } from 'react';

import { useAdminUsers } from '../admin/useAdminUsers';
import type { useAdminVehicles } from '../admin/useAdminVehicles';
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

// The resources page owns vehicle loading, refresh and realtime invalidation.
// Driver rows derive their board information from the exact same snapshot.
export function useLogistDrivers(vehiclesState: ReturnType<typeof useAdminVehicles>) {
  const { logistUsersService } = useAppServices();
  const loadLogistDrivers = useMemo(
    () => () => logistUsersService.listLogistDrivers(),
    [logistUsersService],
  );
  const usersState = useAdminUsers(
    logistUsersService,
    DRIVER_QUERY,
    0,
    loadLogistDrivers,
  );
  const refreshUsers = usersState.refresh;
  const items = useMemo(
    () =>
      createLogistDriverResourceItems({
        users: usersState.users,
        vehicles: vehiclesState.vehicles,
      }),
    [usersState.users, vehiclesState.vehicles],
  );
  const summary = useMemo(() => getLogistDriversSummary(items), [items]);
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
      refresh: refreshUsers,
      summary,
    }),
    [error, isInitialLoading, isRefreshing, items, refreshUsers, summary],
  );
}
