import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { ApiError } from '@project-fleet/api-client';

import { normalizeApiError } from '@/services/api/normalizeApiError';
import { useAppError } from '@/state/AppErrorProvider';
import { useAppServices } from '@/state/AppServicesProvider';
import { useVehicleHistoryStore } from '@/state/VehicleHistoryProvider';
import type { AdminVehiclesService } from './adminVehiclesModel';

export function useVehicleHistory(vehicleId: string, service: AdminVehiclesService) {
  const store = useVehicleHistoryStore(service);
  const { realtime } = useAppServices();
  const { reportError } = useAppError();
  const entry = useSyncExternalStore(store.subscribe, () => store.getEntry(vehicleId));
  const [refreshing, setRefreshing] = useState(false);
  const activeRef = useRef(false);

  useFocusEffect(useCallback(() => {
    const foreground = () => AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
    const synchronize = () => {
      activeRef.current = foreground();
      if (activeRef.current) void store.ensureLoaded(vehicleId);
    };
    if (realtime?.getStatus() !== 'connected') store.invalidate(vehicleId);
    synchronize();
    const unsubscribe = store.subscribe(() => {
      const current = store.getEntry(vehicleId);
      if (activeRef.current && foreground() && current.stale && !current.loading && !current.error) void store.ensureLoaded(vehicleId);
    });
    const subscription = AppState.addEventListener('change', synchronize);
    return () => { activeRef.current = false; unsubscribe(); subscription.remove(); };
  }, [realtime, store, vehicleId]));

  useEffect(() => {
    if (entry.error) reportError(normalizeApiError(entry.error));
  }, [entry.error, reportError]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try { await store.refresh(vehicleId); }
    finally { setRefreshing(false); }
  }, [store, vehicleId]);
  const error = entry.error;
  const notFound = error instanceof ApiError
    ? error.kind === 'not_found' || error.code === 'VEHICLE_NOT_FOUND'
    : (error as { code?: string } | null)?.code === 'VEHICLE_NOT_FOUND';
  const status = error ? (notFound ? 'not_found' : 'error')
    : !entry.data ? 'loading' : refreshing ? 'refreshing' : 'success';
  return {
    lifecycleHistory: entry.data?.lifecycleHistory ?? [],
    maintenanceHistory: entry.data?.maintenanceHistory ?? [],
    shiftHistory: entry.data?.shiftHistory ?? [],
    refresh,
    status,
  };
}
