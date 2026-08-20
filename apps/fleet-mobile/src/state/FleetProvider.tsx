import type { ApiError, DriverService } from '@project-fleet/api-client';
import type {
  BreakdownReason,
  DriverShift,
  DriverTrip,
  FleetUser,
  UrgentRejectionReason,
  Vehicle,
} from '@project-fleet/shared';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import {
  createAuthRequiredError,
  normalizeApiError,
} from '@/services/api/normalizeApiError';
import { useAuth } from '@/state/AuthProvider';
import { canBootstrapFleetWorkspace } from '@/state/fleetBootstrapPolicy';
import { reconcileBreakdownSnapshot } from '@/state/reconcileBreakdownSnapshot';

interface FleetContextValue {
  users: FleetUser[];
  vehicles: Vehicle[];
  shifts: DriverShift[];
  trips: DriverTrip[];
  isReady: boolean;
  isBusy: boolean;
  error: ApiError | null;
  refresh(): Promise<void>;
  startShift(vehicleId: string): Promise<boolean>;
  endShift(shiftId: string): Promise<boolean>;
  endShiftAndLogout(shiftId: string): Promise<boolean>;
  acceptUrgentTrip(tripId: string): Promise<boolean>;
  rejectUrgentTrip(
    tripId: string,
    reason: UrgentRejectionReason,
    comment?: string,
  ): Promise<boolean>;
  reportUrgentTripVehicleProblem(
    tripId: string,
    reason: BreakdownReason,
    comment?: string,
  ): Promise<boolean>;
  advanceTrip(tripId: string): Promise<boolean>;
  reportBreakdown(
    shiftId: string,
    reason: BreakdownReason,
    comment?: string,
  ): Promise<boolean>;
  clearError(): void;
}

const FleetContext = createContext<FleetContextValue | null>(null);

type BootstrapCapableDriverService = DriverService & {
  /**
   * Mock runtime supports the logist demo fleet as well. The real HTTP driver
   * adapter opts into the driver role only, so a logist session never calls a
   * driver-only endpoint during its bootstrap.
   */
  bootstrapRoles?: readonly FleetUser['role'][];
};

export function FleetProvider({
  children,
  service,
}: {
  children: ReactNode;
  service: DriverService;
}) {
  const { currentUser } = useAuth();
  const bootstrapService = service as BootstrapCapableDriverService;
  const [users, setUsers] = useState<FleetUser[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [shifts, setShifts] = useState<DriverShift[]>([]);
  const [trips, setTrips] = useState<DriverTrip[]>([]);
  const [isReady, setIsReady] = useState(false);
  const [pendingOperations, setPendingOperations] = useState(0);
  const [error, setError] = useState<ApiError | null>(null);
  const isBusy = pendingOperations > 0;

  const beginOperation = useCallback(
    () => setPendingOperations((current) => current + 1),
    [],
  );
  const finishOperation = useCallback(
    () => setPendingOperations((current) => Math.max(0, current - 1)),
    [],
  );

  const applySnapshot = useCallback(
    (snapshot: {
      users: FleetUser[];
      vehicles: Vehicle[];
      shifts: DriverShift[];
      trips: DriverTrip[];
    }) => {
      setUsers(snapshot.users);
      setVehicles(snapshot.vehicles);
      setShifts(snapshot.shifts);
      setTrips(snapshot.trips);
    },
    [],
  );

  const refresh = useCallback(async () => {
    if (!currentUser) {
      setError(createAuthRequiredError());
      return;
    }

    if (!canBootstrapFleetWorkspace(currentUser.role, bootstrapService.bootstrapRoles)) {
      setUsers([]);
      setVehicles([]);
      setShifts([]);
      setTrips([]);
      setError(null);
      setIsReady(true);
      return;
    }

    beginOperation();
    setError(null);

    try {
      applySnapshot(await service.getBootstrapState());
    } catch (nextError) {
      setError(normalizeApiError(nextError));
    } finally {
      finishOperation();
      setIsReady(true);
    }
  }, [applySnapshot, beginOperation, bootstrapService, currentUser, finishOperation, service]);

  useEffect(() => {
    let isCancelled = false;

    const synchronizeFleet = async () => {
      await Promise.resolve();
      if (isCancelled) {
        return;
      }

      if (!canBootstrapFleetWorkspace(currentUser?.role ?? null, bootstrapService.bootstrapRoles)) {
        setUsers([]);
        setVehicles([]);
        setShifts([]);
        setTrips([]);
        setError(null);
        setIsReady(true);
        return;
      }

      setIsReady(false);

      try {
        const snapshot = await service.getBootstrapState();
        if (!isCancelled) {
          applySnapshot(snapshot);
        }
      } catch (nextError) {
        if (!isCancelled) {
          setError(normalizeApiError(nextError));
        }
      } finally {
        if (!isCancelled) {
          setIsReady(true);
        }
      }
    };

    void synchronizeFleet();

    return () => {
      isCancelled = true;
    };
  }, [applySnapshot, bootstrapService, currentUser, service]);

  useEffect(() => {
    const pollable = service as DriverService & { pollingIntervalMs?: number };
    if (
      !pollable.pollingIntervalMs ||
      !canBootstrapFleetWorkspace(currentUser?.role ?? null, bootstrapService.bootstrapRoles)
    ) {
      return undefined;
    }
    const timer = setInterval(() => {
      void service.getBootstrapState().then(applySnapshot).catch(() => {
        // Keep the last usable shared snapshot during a temporary server outage.
      });
    }, pollable.pollingIntervalMs);
    return () => clearInterval(timer);
  }, [applySnapshot, bootstrapService, currentUser, service]);

  useEffect(() => {
    const subscribable = service as DriverService & {
      subscribe?: (listener: () => void) => () => void;
    };
    return subscribable.subscribe?.(() => {
      if (!canBootstrapFleetWorkspace(currentUser?.role ?? null, bootstrapService.bootstrapRoles)) {
        return;
      }
      void service.getBootstrapState().then(applySnapshot).catch(() => {
        // A regular refresh will surface a transport error; a mock event must
        // never erase a still usable Fleet snapshot.
      });
    }) ?? undefined;
  }, [applySnapshot, bootstrapService, currentUser, service]);

  const startShift = useCallback(
    async (vehicleId: string) => {
      if (!currentUser) {
        setError(createAuthRequiredError());
        return false;
      }

      beginOperation();
      setError(null);

      try {
        await service.startShift(vehicleId);
        applySnapshot(await service.getBootstrapState());
        return true;
      } catch (nextError) {
        setError(normalizeApiError(nextError));
        return false;
      } finally {
        finishOperation();
      }
    },
    [applySnapshot, beginOperation, currentUser, finishOperation, service],
  );

  const endShift = useCallback(
    async (shiftId: string) => {
      if (!currentUser) {
        setError(createAuthRequiredError());
        return false;
      }

      beginOperation();
      setError(null);

      try {
        await service.endShift(shiftId);
        applySnapshot(await service.getBootstrapState());
        return true;
      } catch (nextError) {
        setError(normalizeApiError(nextError));
        return false;
      } finally {
        finishOperation();
      }
    },
    [applySnapshot, beginOperation, currentUser, finishOperation, service],
  );

  const endShiftAndLogout = useCallback(
    async (shiftId: string) => {
      if (!currentUser) {
        setError(createAuthRequiredError());
        return false;
      }

      beginOperation();
      setError(null);

      try {
        await service.endShiftAndLogout(shiftId);
        return true;
      } catch (nextError) {
        setError(normalizeApiError(nextError));
        return false;
      } finally {
        finishOperation();
      }
    },
    [beginOperation, currentUser, finishOperation, service],
  );

  const acceptUrgentTrip = useCallback(
    async (tripId: string) => {
      if (!currentUser) {
        setError(createAuthRequiredError());
        return false;
      }

      beginOperation();
      setError(null);

      try {
        await service.acceptUrgentTrip(tripId);
        applySnapshot(await service.getBootstrapState());
        return true;
      } catch (nextError) {
        setError(normalizeApiError(nextError));
        return false;
      } finally {
        finishOperation();
      }
    },
    [applySnapshot, beginOperation, currentUser, finishOperation, service],
  );

  const rejectUrgentTrip = useCallback(
    async (
      tripId: string,
      reason: UrgentRejectionReason,
      comment?: string,
    ) => {
      if (!currentUser) {
        setError(createAuthRequiredError());
        return false;
      }

      beginOperation();
      setError(null);

      try {
        await service.rejectUrgentTrip(tripId, reason, comment);
        applySnapshot(await service.getBootstrapState());
        return true;
      } catch (nextError) {
        if (reason === 'timeout') {
          // The server worker owns timeout finalization. A late or unavailable
          // recovery response is not a driver error and must not turn the
          // informational deadline notice into a danger notification.
          return true;
        }
        setError(normalizeApiError(nextError));
        return false;
      } finally {
        finishOperation();
      }
    },
    [applySnapshot, beginOperation, currentUser, finishOperation, service],
  );

  const reportUrgentTripVehicleProblem = useCallback(
    async (tripId: string, reason: BreakdownReason, comment?: string) => {
      if (!currentUser) {
        setError(createAuthRequiredError());
        return false;
      }

      beginOperation();
      setError(null);

      try {
        const completedShift = await service.reportUrgentTripVehicleProblem(
          tripId,
          reason,
          comment,
        );

        try {
          applySnapshot(await service.getBootstrapState());
        } catch {
          applySnapshot(
            reconcileBreakdownSnapshot(
              { shifts, trips, users, vehicles },
              completedShift,
            ),
          );
        }
        return true;
      } catch (nextError) {
        setError(normalizeApiError(nextError));
        return false;
      } finally {
        finishOperation();
      }
    },
    [
      applySnapshot,
      beginOperation,
      currentUser,
      finishOperation,
      service,
      shifts,
      trips,
      users,
      vehicles,
    ],
  );

  const advanceTrip = useCallback(
    async (tripId: string) => {
      if (!currentUser) {
        setError(createAuthRequiredError());
        return false;
      }

      beginOperation();
      setError(null);

      try {
        await service.advanceTrip(tripId);
        applySnapshot(await service.getBootstrapState());
        return true;
      } catch (nextError) {
        setError(normalizeApiError(nextError));
        return false;
      } finally {
        finishOperation();
      }
    },
    [applySnapshot, beginOperation, currentUser, finishOperation, service],
  );

  const reportBreakdown = useCallback(
    async (shiftId: string, reason: BreakdownReason, comment?: string) => {
      if (!currentUser) {
        setError(createAuthRequiredError());
        return false;
      }

      beginOperation();
      setError(null);

      try {
        const completedShift = await service.reportBreakdown(
          shiftId,
          reason,
          comment,
        );

        try {
          applySnapshot(await service.getBootstrapState());
        } catch {
          // The breakdown command has already been confirmed by the service.
          // Keep the driver out of a stale active-shift UI and let the next
          // regular refresh replace this minimal reconciled snapshot.
          applySnapshot(
            reconcileBreakdownSnapshot(
              { shifts, trips, users, vehicles },
              completedShift,
            ),
          );
        }
        return true;
      } catch (nextError) {
        setError(normalizeApiError(nextError));
        return false;
      } finally {
        finishOperation();
      }
    },
    [
      applySnapshot,
      beginOperation,
      currentUser,
      finishOperation,
      service,
      shifts,
      trips,
      users,
      vehicles,
    ],
  );

  const clearError = useCallback(() => setError(null), []);

  const value = useMemo<FleetContextValue>(
    () => ({
      users,
      vehicles,
      shifts,
      trips,
      isReady,
      isBusy,
      error,
      refresh,
      startShift,
      endShift,
      endShiftAndLogout,
      acceptUrgentTrip,
      rejectUrgentTrip,
      reportUrgentTripVehicleProblem,
      advanceTrip,
      reportBreakdown,
      clearError,
    }),
    [
      clearError,
      acceptUrgentTrip,
      advanceTrip,
      endShift,
      endShiftAndLogout,
      error,
      isBusy,
      isReady,
      refresh,
      rejectUrgentTrip,
      reportUrgentTripVehicleProblem,
      reportBreakdown,
      shifts,
      startShift,
      trips,
      users,
      vehicles,
    ],
  );

  return <FleetContext.Provider value={value}>{children}</FleetContext.Provider>;
}

export function useFleet() {
  const context = useContext(FleetContext);
  if (!context) {
    throw new Error('useFleet must be used inside FleetProvider.');
  }

  return context;
}
