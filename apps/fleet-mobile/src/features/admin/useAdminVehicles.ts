import { useRealtimeInvalidation } from '@/state/useRealtimeInvalidation';
import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  type AdminVehiclesService,
  type ListVehiclesInput,
  type VehicleDto,
} from './adminVehiclesModel';

export type AdminVehiclesLoadStatus =
  | 'error'
  | 'idle'
  | 'loading'
  | 'refreshing'
  | 'success';

export const useAdminVehicles = (
  service: AdminVehiclesService,
  input: ListVehiclesInput,
  reloadKey = 0,
) => {
  const [state, setState] = useState<{
    error: Error | null;
    status: AdminVehiclesLoadStatus;
    vehicles: VehicleDto[];
  }>({
    error: null,
    status: 'loading',
    vehicles: [],
  });

  const load = useCallback(
    async (nextStatus: AdminVehiclesLoadStatus) => {
      setState((current) => ({
        error: null,
        status: nextStatus,
        vehicles: current.vehicles,
      }));

      try {
        const result = await service.listVehicles(input);
        setState({ error: null, status: 'success', vehicles: result.items });
      } catch (nextError) {
        setState((current) => ({
          error:
            nextError instanceof Error ? nextError : new Error(String(nextError)),
          status: 'error',
          vehicles: current.vehicles,
        }));
      }
    },
    [input, service],
  );

  useRealtimeInvalidation('vehicle,shift,user', () => load('refreshing'));

  useEffect(() => {
    let isCancelled = false;

    const loadInitialVehicles = async () => {
      setState((current) => ({
        error: null,
        status: 'loading',
        vehicles: current.vehicles,
      }));

      try {
        const result = await service.listVehicles(input);
        if (!isCancelled) {
          setState({
            error: null,
            status: 'success',
            vehicles: result.items,
          });
        }
      } catch (nextError) {
        if (!isCancelled) {
          setState((current) => ({
            error:
              nextError instanceof Error
                ? nextError
                : new Error(String(nextError)),
            status: 'error',
            vehicles: current.vehicles,
          }));
        }
      }
    };

    void loadInitialVehicles();

    return () => {
      isCancelled = true;
    };
  }, [input, reloadKey, service]);

  const refresh = useCallback(async () => {
    await load(state.vehicles.length > 0 ? 'refreshing' : 'loading');
  }, [load, state.vehicles.length]);

  return useMemo(() => ({
    ...state,
    refresh,
  }), [refresh, state]);
};
