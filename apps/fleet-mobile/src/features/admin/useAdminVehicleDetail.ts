import { shouldRefreshVehicleRead } from './vehicleReadInvalidation';
import { useRealtimeInvalidation } from '@/state/useRealtimeInvalidation';
import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError } from '@project-fleet/api-client';

import { normalizeApiError } from '@/services/api/normalizeApiError';
import { useVehicleHistoryStore } from '@/state/VehicleHistoryProvider';
import { useAppError } from '@/state/AppErrorProvider';

import {
  type AdminVehiclesService,
  type DeleteVehicleResult,
  type StartVehicleMaintenanceInput,
  type VehicleDto,
  type VehicleLifecycleHistoryItem,
  type VehicleMaintenanceHistoryItem,
  type VehicleShiftHistoryItem,
  type VehicleStatus,
} from './adminVehiclesModel';

export type AdminVehicleDetailStatus =
  | 'error'
  | 'loading'
  | 'not_found'
  | 'refreshing'
  | 'success';

export type AdminVehicleActionName =
  | 'archive'
  | 'restore'
  | 'activate'
  | 'deactivate'
  | 'delete'
  | 'maintenance'
  | 'technical_status'
  | 'unassign_driver';

export interface VehicleMaintenanceCommandResult {
  kind: 'failed' | 'success' | 'version_conflict';
  vehicle: VehicleDto | null;
}

export interface AdminVehicleDetailState {
  actionError: string | null;
  actionLoading: AdminVehicleActionName | null;
  error: Error | null;
  lifecycleHistory: VehicleLifecycleHistoryItem[];
  maintenanceHistory: VehicleMaintenanceHistoryItem[];
  shiftHistory: VehicleShiftHistoryItem[];
  status: AdminVehicleDetailStatus;
  vehicle: VehicleDto | null;
}

export interface UseAdminVehicleDetailResult extends AdminVehicleDetailState {
  archiveVehicle(): Promise<VehicleDto | null>;
  restoreVehicle(): Promise<VehicleDto | null>;
  activateVehicle(): Promise<VehicleDto | null>;
  clearActionError(): void;
  deactivateVehicle(): Promise<VehicleDto | null>;
  deleteVehicle(): Promise<DeleteVehicleResult | null>;
  refresh(): Promise<void>;
  showActionError(message: string): void;
  startMaintenance(
    input: Omit<StartVehicleMaintenanceInput, 'expectedVersion'>,
  ): Promise<VehicleMaintenanceCommandResult>;
  unassignDriver(): Promise<VehicleDto | null>;
  updateTechnicalStatus(status: VehicleStatus): Promise<VehicleDto | null>;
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

const isPotentiallyAmbiguousMutationError = (error: ApiError) =>
  error.kind === 'network' ||
  error.kind === 'timeout' ||
  error.kind === 'server' ||
  error.kind === 'invalid_response' ||
  error.kind === 'unknown';

const getActionErrorMessage = (error: unknown) => {
  if (isVersionConflict(error)) {
    return 'Дані борта вже змінилися. Перевірте актуальний стан і повторіть дію.';
  }

  if (isApiErrorCode(error, 'VEHICLE_HAS_ACTIVE_SHIFT')) {
    return 'Неможливо виконати дію, поки на борту є активна зміна.';
  }

  if (isApiErrorCode(error, 'VEHICLE_HAS_ASSIGNED_DRIVER')) {
    return 'Спочатку зніміть закріплення водія.';
  }

  if (isApiErrorCode(error, 'VEHICLE_MUST_BE_INACTIVE_TO_DELETE')) {
    return 'Перед видаленням потрібно деактивувати борт.';
  }

  if (isApiErrorCode(error, 'VEHICLE_HAS_HISTORY')) {
    return 'Борт з історією змін або ремонтів не можна видалити.';
  }

  const archiveErrors: Record<string, string> = {
    VEHICLE_HAS_ACTIVE_ASSIGNMENTS: 'Спочатку завершіть або переназначте всі незавершені рейси борта.',
    VEHICLE_HAS_OPEN_MAINTENANCE: 'Спочатку завершіть ремонт борта.',
    VEHICLE_HAS_OPEN_SANITATION: 'Спочатку завершіть санітарну обробку борта.',
    VEHICLE_ARCHIVED: 'Спочатку відновіть борт з архіву.',
    VEHICLE_ALREADY_ARCHIVED: 'Борт уже в архіві. Оновіть сторінку.',
    VEHICLE_NOT_ARCHIVED: 'Борт уже відновлено. Оновіть сторінку.',
  };
  for (const [code, message] of Object.entries(archiveErrors)) {
    if (isApiErrorCode(error, code)) return message;
  }
  if (isApiErrorCode(error, 'VALIDATION_ERROR')) {
    return error instanceof ApiError
      ? error.message
      : 'Перевірте введені дані та повторіть дію.';
  }

  return 'Не вдалося виконати дію. Спробуйте ще раз.';
};

export function useAdminVehicleDetail(
  vehicleId: string,
  service: AdminVehiclesService,
  reloadKey = 0,
): UseAdminVehicleDetailResult {
  const { reportError } = useAppError();
  const historyStore = useVehicleHistoryStore(service);
  const actionInFlightRef = useRef(false);
  const idempotencySequenceRef = useRef(0);
  const [state, setState] = useState<AdminVehicleDetailState>({
    actionError: null,
    actionLoading: null,
    error: null,
    lifecycleHistory: [],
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
        const historyRevision = historyStore.getRevision(vehicleId);
        const [
          vehicle,
          shiftHistory,
          maintenanceHistory,
          lifecycleHistory,
        ] = await Promise.all([
          service.getVehicle(vehicleId),
          service.listVehicleShiftHistory(vehicleId),
          service.listVehicleMaintenanceHistory(vehicleId),
          service.listVehicleLifecycleHistory(vehicleId),
        ]);
        historyStore.seed(vehicleId, { shiftHistory, maintenanceHistory, lifecycleHistory }, historyRevision);
        setState({
          actionError: null,
          actionLoading: null,
          error: null,
          lifecycleHistory,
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
    [historyStore, reportError, service, vehicleId],
  );

  useEffect(() => {
    let isCancelled = false;

    const loadInitialVehicle = async () => {
      setState((current) => ({
        ...current,
        actionError: null,
        actionLoading: null,
        error: null,
        lifecycleHistory: [],
        maintenanceHistory: [],
        shiftHistory: [],
        status: 'loading',
        vehicle: current.vehicle?.id === vehicleId ? current.vehicle : null,
      }));

      try {
        const historyRevision = historyStore.getRevision(vehicleId);
        const [
          vehicle,
          shiftHistory,
          maintenanceHistory,
          lifecycleHistory,
        ] = await Promise.all([
          service.getVehicle(vehicleId),
          service.listVehicleShiftHistory(vehicleId),
          service.listVehicleMaintenanceHistory(vehicleId),
          service.listVehicleLifecycleHistory(vehicleId),
        ]);
        if (!isCancelled) {
          historyStore.seed(vehicleId, { shiftHistory, maintenanceHistory, lifecycleHistory }, historyRevision);
          setState({
            actionError: null,
            actionLoading: null,
            error: null,
            lifecycleHistory,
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
  }, [historyStore, reloadKey, reportError, service, vehicleId]);

  // A refresh in the full history route also updates the preview on return.
  useEffect(() => historyStore.subscribe(() => {
    const entry = historyStore.getEntry(vehicleId);
    if (!entry.data || entry.stale) return;
    const data = entry.data;
    setState((current) => current.vehicle?.id === vehicleId
      ? { ...current, ...data }
      : current);
  }), [historyStore, vehicleId]);

  const clearActionError = useCallback(() => {
    setState((current) => ({ ...current, actionError: null }));
  }, []);

  const showActionError = useCallback((message: string) => {
    setState((current) => ({ ...current, actionError: message }));
  }, []);

  useRealtimeInvalidation('vehicle,shift,order,user', () => loadVehicle('refreshing'), undefined,
    batch => shouldRefreshVehicleRead(batch, vehicleId));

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
        historyStore.invalidate(vehicle.id);
        const lifecycleHistory =
          ['activate', 'deactivate', 'archive', 'restore'].includes(actionName)
            ? await service.listVehicleLifecycleHistory(vehicle.id).catch(() => null)
            : null;
        setState((current) => ({
          ...current,
          actionError: null,
          actionLoading: null,
          error: null,
          lifecycleHistory: lifecycleHistory ?? current.lifecycleHistory,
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
    [historyStore, loadVehicle, reportError, service, state.vehicle],
  );

  const updateTechnicalStatus = useCallback(
    async (nextStatus: VehicleStatus) => {
      if (actionInFlightRef.current || !state.vehicle) {
        return null;
      }

      actionInFlightRef.current = true;
      const sourceVehicle = state.vehicle;
      const idempotencyKey = createIdempotencyKey('technical_status');
      setState((current) => ({
        ...current,
        actionError: null,
        actionLoading: 'technical_status',
      }));

      try {
        if (nextStatus !== 'available' || sourceVehicle.status !== 'maintenance') {
          throw new ApiError({
            code: 'VEHICLE_STATUS_COMMAND_REQUIRED',
            kind: 'validation',
            message: 'Для цієї зміни технічного стану потрібна окрема команда.',
          });
        }
        const vehicle = await service.completeMaintenance(
          sourceVehicle.id,
          { expectedVersion: sourceVehicle.version },
          { idempotencyKey },
        );
        historyStore.invalidate(sourceVehicle.id);
        const maintenanceHistory =
          sourceVehicle.status === 'maintenance' && nextStatus === 'available'
            ? await service.listVehicleMaintenanceHistory(sourceVehicle.id)
            : null;
        setState((current) => ({
          ...current,
          actionError: null,
          actionLoading: null,
          error: null,
          maintenanceHistory: maintenanceHistory ?? current.maintenanceHistory,
          status: 'success',
          vehicle,
        }));
        return vehicle;
      } catch (error) {
        const normalizedError = normalizeApiError(error);

        if (isVersionConflict(normalizedError)) {
          await loadVehicle('refreshing');
          setState((current) => ({
            ...current,
            actionError: getActionErrorMessage(normalizedError),
            actionLoading: null,
          }));
          reportError(normalizedError);
          return null;
        }

        if (isPotentiallyAmbiguousMutationError(normalizedError)) {
          historyStore.invalidate(sourceVehicle.id);
          try {
            const freshVehicle = await service.getVehicle(sourceVehicle.id);
            if (freshVehicle.status === nextStatus) {
              setState((current) => ({
                ...current,
                actionError: null,
                actionLoading: null,
                error: null,
                status: 'success',
                vehicle: freshVehicle,
              }));
              return freshVehicle;
            }
          } catch {
            // Keep the original mutation error visible; the reconciliation fetch is best effort.
          }
        }

        reportError(normalizedError);
        setState((current) => ({
          ...current,
          actionError: getActionErrorMessage(normalizedError),
          actionLoading: null,
        }));
        return null;
      } finally {
        actionInFlightRef.current = false;
      }
    },
    [createIdempotencyKey, historyStore, loadVehicle, reportError, service, state.vehicle],
  );

  const startMaintenance = useCallback(
    async (
      input: Omit<StartVehicleMaintenanceInput, 'expectedVersion'>,
    ): Promise<VehicleMaintenanceCommandResult> => {
      if (actionInFlightRef.current || !state.vehicle) {
        return { kind: 'failed', vehicle: null };
      }

      actionInFlightRef.current = true;
      const sourceVehicle = state.vehicle;
      const idempotencyKey = createIdempotencyKey('maintenance');
      setState((current) => ({
        ...current,
        actionError: null,
        actionLoading: 'maintenance',
      }));

      try {
        const vehicle = await service.startMaintenance(
          sourceVehicle.id,
          { ...input, expectedVersion: sourceVehicle.version },
          { idempotencyKey },
        );
        historyStore.invalidate(sourceVehicle.id);
        const maintenanceHistory = await service.listVehicleMaintenanceHistory(
          sourceVehicle.id,
        );
        setState((current) => ({
          ...current,
          actionError: null,
          actionLoading: null,
          error: null,
          maintenanceHistory,
          status: 'success',
          vehicle,
        }));
        return { kind: 'success', vehicle };
      } catch (error) {
        const normalizedError = normalizeApiError(error);

        if (isVersionConflict(normalizedError)) {
          await loadVehicle('refreshing');
          setState((current) => ({
            ...current,
            actionError: getActionErrorMessage(normalizedError),
            actionLoading: null,
          }));
          reportError(normalizedError);
          return { kind: 'version_conflict', vehicle: null };
        }

        if (isPotentiallyAmbiguousMutationError(normalizedError)) {
          historyStore.invalidate(sourceVehicle.id);
          try {
            const [freshVehicle, maintenanceHistory] = await Promise.all([
              service.getVehicle(sourceVehicle.id),
              service.listVehicleMaintenanceHistory(sourceVehicle.id),
            ]);
            const expectedDescription = input.reason === 'other'
              ? input.comment?.trim()
              : undefined;
            const hasMatchingOpenMaintenance = maintenanceHistory.some(
              (entry) =>
                entry.status === 'open' &&
                (expectedDescription
                  ? entry.description.includes(expectedDescription)
                  : true),
            );
            if (
              freshVehicle.status === 'maintenance' &&
              hasMatchingOpenMaintenance
            ) {
              setState((current) => ({
                ...current,
                actionError: null,
                actionLoading: null,
                error: null,
                maintenanceHistory,
                status: 'success',
                vehicle: freshVehicle,
              }));
              return { kind: 'success', vehicle: freshVehicle };
            }
          } catch {
            // The best-effort reconciliation must not hide the original error.
          }
        }

        reportError(normalizedError);
        setState((current) => ({
          ...current,
          actionError: getActionErrorMessage(normalizedError),
          actionLoading: null,
        }));
        return { kind: 'failed', vehicle: null };
      } finally {
        actionInFlightRef.current = false;
      }
    },
    [createIdempotencyKey, historyStore, loadVehicle, reportError, service, state.vehicle],
  );

  const archiveVehicle = useCallback(() => runVehicleAction('archive', (vehicle) => service.archiveVehicle(vehicle.id, { expectedVersion: vehicle.version }, { idempotencyKey: createIdempotencyKey('archive') }), (vehicle) => vehicle), [createIdempotencyKey, runVehicleAction, service]);

  const restoreVehicle = useCallback(() => runVehicleAction('restore', (vehicle) => service.restoreVehicle(vehicle.id, { expectedVersion: vehicle.version }, { idempotencyKey: createIdempotencyKey('restore') }), (vehicle) => vehicle), [createIdempotencyKey, runVehicleAction, service]);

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

  const unassignDriver = useCallback(
    () =>
      runVehicleAction(
        'unassign_driver',
        (vehicle) =>
          service.assignDriver(
            vehicle.id,
            { assignedDriver: null, expectedVersion: vehicle.version },
            { idempotencyKey: createIdempotencyKey('unassign_driver') },
          ),
        (vehicle) => vehicle,
      ),
    [createIdempotencyKey, runVehicleAction, service],
  );

  return {
    ...state,
    archiveVehicle,
    restoreVehicle,
    activateVehicle,
    clearActionError,
    deactivateVehicle,
    deleteVehicle,
    refresh,
    showActionError,
    startMaintenance,
    unassignDriver,
    updateTechnicalStatus,
  };
}
