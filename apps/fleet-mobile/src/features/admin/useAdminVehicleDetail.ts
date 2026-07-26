import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError } from '@project-fleet/api-client';

import { normalizeApiError } from '@/services/api/normalizeApiError';
import { useAppError } from '@/state/AppErrorProvider';

import {
  type AdminVehiclesService,
  type DeleteVehicleResult,
  type VehicleDto,
  type VehicleMaintenanceHistoryItem,
  type VehicleShiftHistoryItem,
} from './adminVehiclesModel';

export type AdminVehicleDetailStatus =
  | 'error'
  | 'loading'
  | 'not_found'
  | 'refreshing'
  | 'success';

export type AdminVehicleActionName = 'activate' | 'deactivate' | 'delete';

export interface AdminVehicleDetailState {
  actionError: string | null;
  actionLoading: AdminVehicleActionName | null;
  error: Error | null;
  maintenanceHistory: VehicleMaintenanceHistoryItem[];
  shiftHistory: VehicleShiftHistoryItem[];
  status: AdminVehicleDetailStatus;
  vehicle: VehicleDto | null;
}

export interface UseAdminVehicleDetailResult extends AdminVehicleDetailState {
  activateVehicle(): Promise<VehicleDto | null>;
  clearActionError(): void;
  deactivateVehicle(): Promise<VehicleDto | null>;
  deleteVehicle(): Promise<DeleteVehicleResult | null>;
  refresh(): Promise<void>;
}

const toError = (error: unknown) =>
  error instanceof Error ? error : new Error('Unknown error');

const isApiErrorCode = (error: unknown, code: string) =>
  error instanceof ApiError
    ? error.code === code
    : typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === code;

const isNotFoundError = (error: unknown) =>
  error instanceof ApiError
    ? error.code === 'VEHICLE_NOT_FOUND' || error.kind === 'not_found'
    : isApiErrorCode(error, 'VEHICLE_NOT_FOUND');

const isVersionConflict = (error: unknown) =>
  isApiErrorCode(error, 'VERSION_CONFLICT');

const getActionErrorMessage = (error: unknown) => {
  if (isVersionConflict(error)) {
    return 'Дані борта вже змінено. Актуальні дані завантажено повторно.';
  }

  if (isApiErrorCode(error, 'VEHICLE_HAS_ACTIVE_SHIFT')) {
    return 'Неможливо виконати дію, поки на борту є активна зміна.';
  }

  if (isApiErrorCode(error, 'VEHICLE_HAS_ASSIGNED_DRIVER')) {
    return 'Перед видаленням потрібно зняти закріпленого водія.';
  }

  if (isApiErrorCode(error, 'VEHICLE_MUST_BE_INACTIVE_TO_DELETE')) {
    return 'Перед видаленням потрібно деактивувати борт.';
  }

  if (isApiErrorCode(error, 'VEHICLE_HAS_HISTORY')) {
    return 'Борт з історією змін або ремонтів не можна видалити.';
  }

  return 'Не вдалося виконати дію. Спробуйте ще раз.';
};

export function useAdminVehicleDetail(
  vehicleId: string,
  service: AdminVehiclesService,
): UseAdminVehicleDetailResult {
  const { reportError } = useAppError();
  const actionInFlightRef = useRef(false);
  const idempotencySequenceRef = useRef(0);
  const [state, setState] = useState<AdminVehicleDetailState>({
    actionError: null,
    actionLoading: null,
    error: null,
    maintenanceHistory: [],
    shiftHistory: [],
    status: 'loading',
    vehicle: null,
  });

  const createIdempotencyKey = useCallback((operation: AdminVehicleActionName) => {
    idempotencySequenceRef.current += 1;
    return [
      'mobile-admin-vehicle',
      operation,
      vehicleId,
      Date.now(),
      idempotencySequenceRef.current,
    ].join(':');
  }, [vehicleId]);

  const loadVehicle = useCallback(
    async (mode: 'loading' | 'refreshing') => {
      setState((current) => ({
        ...current,
        actionError: null,
        actionLoading: current.actionLoading,
        error: null,
        status: mode,
        vehicle: mode === 'loading' ? null : current.vehicle,
      }));

      try {
        const [vehicle, shiftHistory, maintenanceHistory] = await Promise.all([
          service.getVehicle(vehicleId),
          service.listVehicleShiftHistory(vehicleId),
          service.listVehicleMaintenanceHistory(vehicleId),
        ]);
        setState({
          actionError: null,
          actionLoading: null,
          error: null,
          maintenanceHistory,
          shiftHistory,
          status: 'success',
          vehicle,
        });
      } catch (error) {
        reportError(normalizeApiError(error));
        setState((current) => ({
          ...current,
          actionError: null,
          actionLoading: null,
          error: toError(error),
          status: isNotFoundError(error) ? 'not_found' : 'error',
          vehicle: mode === 'loading' ? null : current.vehicle,
        }));
      }
    },
    [reportError, service, vehicleId],
  );

  useEffect(() => {
    let isCancelled = false;

    const loadInitialVehicle = async () => {
      setState((current) => ({
        ...current,
        actionError: null,
        actionLoading: null,
        error: null,
        maintenanceHistory: [],
        shiftHistory: [],
        status: 'loading',
        vehicle: current.vehicle?.id === vehicleId ? current.vehicle : null,
      }));

      try {
        const [vehicle, shiftHistory, maintenanceHistory] = await Promise.all([
          service.getVehicle(vehicleId),
          service.listVehicleShiftHistory(vehicleId),
          service.listVehicleMaintenanceHistory(vehicleId),
        ]);
        if (!isCancelled) {
          setState({
            actionError: null,
            actionLoading: null,
            error: null,
            maintenanceHistory,
            shiftHistory,
            status: 'success',
            vehicle,
          });
        }
      } catch (error) {
        if (!isCancelled) {
          reportError(normalizeApiError(error));
          setState((current) => ({
            ...current,
            actionError: null,
            actionLoading: null,
            error: toError(error),
            maintenanceHistory: [],
            shiftHistory: [],
            status: isNotFoundError(error) ? 'not_found' : 'error',
            vehicle: null,
          }));
        }
      }
    };

    void loadInitialVehicle();

    return () => {
      isCancelled = true;
    };
  }, [reportError, service, vehicleId]);

  const clearActionError = useCallback(() => {
    setState((current) => ({ ...current, actionError: null }));
  }, []);

  const refresh = useCallback(() => loadVehicle('refreshing'), [loadVehicle]);

  const runVehicleAction = useCallback(
    async <Result,>(
      actionName: AdminVehicleActionName,
      command: (vehicle: VehicleDto) => Promise<Result>,
      getVehicleFromResult: (result: Result, vehicle: VehicleDto) => VehicleDto,
    ) => {
      if (actionInFlightRef.current || !state.vehicle) {
        return null;
      }

      actionInFlightRef.current = true;
      setState((current) => ({
        ...current,
        actionError: null,
        actionLoading: actionName,
      }));

      try {
        const result = await command(state.vehicle);
        const vehicle = getVehicleFromResult(result, state.vehicle);
        setState((current) => ({
          ...current,
          actionError: null,
          actionLoading: null,
          error: null,
          status: 'success',
          vehicle,
        }));
        return result;
      } catch (error) {
        reportError(normalizeApiError(error));
        if (isVersionConflict(error)) {
          await loadVehicle('refreshing');
        }
        setState((current) => ({
          ...current,
          actionError: getActionErrorMessage(error),
          actionLoading: null,
        }));
        return null;
      } finally {
        actionInFlightRef.current = false;
      }
    },
    [loadVehicle, reportError, state.vehicle],
  );

  const activateVehicle = useCallback(
    () =>
      runVehicleAction(
        'activate',
        (vehicle) =>
          service.activateVehicle(
            vehicle.id,
            { expectedVersion: vehicle.version },
            { idempotencyKey: createIdempotencyKey('activate') },
          ),
        (vehicle) => vehicle,
      ),
    [createIdempotencyKey, runVehicleAction, service],
  );

  const deactivateVehicle = useCallback(
    () =>
      runVehicleAction(
        'deactivate',
        (vehicle) =>
          service.deactivateVehicle(
            vehicle.id,
            { expectedVersion: vehicle.version },
            { idempotencyKey: createIdempotencyKey('deactivate') },
          ),
        (vehicle) => vehicle,
      ),
    [createIdempotencyKey, runVehicleAction, service],
  );

  const deleteVehicle = useCallback(
    () =>
      runVehicleAction(
        'delete',
        (vehicle) =>
          service.deleteVehicle(
            vehicle.id,
            { expectedVersion: vehicle.version },
            { idempotencyKey: createIdempotencyKey('delete') },
          ),
        (_result, vehicle) => vehicle,
      ),
    [createIdempotencyKey, runVehicleAction, service],
  );

  return {
    ...state,
    activateVehicle,
    clearActionError,
    deactivateVehicle,
    deleteVehicle,
    refresh,
  };
}
