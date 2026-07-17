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

import { mockFleetService } from '@/services/fleet/mockFleetService';

interface FleetContextValue {
  users: FleetUser[];
  vehicles: Vehicle[];
  shifts: DriverShift[];
  trips: DriverTrip[];
  currentUser: FleetUser | null;
  isReady: boolean;
  isBusy: boolean;
  error: string | null;
  signIn(userId: string): Promise<FleetUser | null>;
  signOut(): void;
  refresh(): Promise<void>;
  startShift(vehicleId: string): Promise<boolean>;
  endShift(shiftId: string): Promise<boolean>;
  acceptUrgentTrip(tripId: string): Promise<boolean>;
  rejectUrgentTrip(
    tripId: string,
    reason: UrgentRejectionReason,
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

const getErrorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Сталася невідома помилка.';

export function FleetProvider({ children }: { children: ReactNode }) {
  const [users, setUsers] = useState<FleetUser[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [shifts, setShifts] = useState<DriverShift[]>([]);
  const [trips, setTrips] = useState<DriverTrip[]>([]);
  const [currentUser, setCurrentUser] = useState<FleetUser | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [pendingOperations, setPendingOperations] = useState(0);
  const [error, setError] = useState<string | null>(null);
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
      setCurrentUser((activeUser) => {
        if (!activeUser) {
          return null;
        }

        const refreshedUser = snapshot.users.find(
          (user) => user.id === activeUser.id,
        );
        return refreshedUser?.isActive ? refreshedUser : null;
      });
    },
    [],
  );

  const refresh = useCallback(async () => {
    beginOperation();
    setError(null);

    try {
      applySnapshot(await mockFleetService.getSnapshot());
    } catch (nextError) {
      setError(getErrorMessage(nextError));
    } finally {
      finishOperation();
      setIsReady(true);
    }
  }, [applySnapshot, beginOperation, finishOperation]);

  useEffect(() => {
    let isCancelled = false;

    void mockFleetService
      .getSnapshot()
      .then((snapshot) => {
        if (!isCancelled) {
          applySnapshot(snapshot);
        }
      })
      .catch((nextError: unknown) => {
        if (!isCancelled) {
          setError(getErrorMessage(nextError));
        }
      })
      .finally(() => {
        if (!isCancelled) {
          setIsReady(true);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [applySnapshot]);

  const signIn = useCallback(async (userId: string) => {
    beginOperation();
    setError(null);

    try {
      const user = await mockFleetService.signIn(userId);
      setCurrentUser(user);
      return user;
    } catch (nextError) {
      setError(getErrorMessage(nextError));
      return null;
    } finally {
      finishOperation();
    }
  }, [beginOperation, finishOperation]);

  const signOut = useCallback(() => {
    setCurrentUser(null);
    setError(null);
  }, []);

  const startShift = useCallback(
    async (vehicleId: string) => {
      if (!currentUser) {
        setError('Спочатку увійдіть у застосунок.');
        return false;
      }

      beginOperation();
      setError(null);

      try {
        await mockFleetService.startShift(currentUser.id, vehicleId);
        applySnapshot(await mockFleetService.getSnapshot());
        return true;
      } catch (nextError) {
        setError(getErrorMessage(nextError));
        return false;
      } finally {
        finishOperation();
      }
    },
    [applySnapshot, beginOperation, currentUser, finishOperation],
  );

  const endShift = useCallback(
    async (shiftId: string) => {
      if (!currentUser) {
        setError('Спочатку увійдіть у застосунок.');
        return false;
      }

      beginOperation();
      setError(null);

      try {
        await mockFleetService.endShift(currentUser.id, shiftId);
        applySnapshot(await mockFleetService.getSnapshot());
        return true;
      } catch (nextError) {
        setError(getErrorMessage(nextError));
        return false;
      } finally {
        finishOperation();
      }
    },
    [applySnapshot, beginOperation, currentUser, finishOperation],
  );

  const acceptUrgentTrip = useCallback(
    async (tripId: string) => {
      if (!currentUser) {
        setError('Спочатку увійдіть у застосунок.');
        return false;
      }

      beginOperation();
      setError(null);

      try {
        await mockFleetService.acceptUrgentTrip(currentUser.id, tripId);
        applySnapshot(await mockFleetService.getSnapshot());
        return true;
      } catch (nextError) {
        setError(getErrorMessage(nextError));
        return false;
      } finally {
        finishOperation();
      }
    },
    [applySnapshot, beginOperation, currentUser, finishOperation],
  );

  const rejectUrgentTrip = useCallback(
    async (
      tripId: string,
      reason: UrgentRejectionReason,
      comment?: string,
    ) => {
      if (!currentUser) {
        setError('Спочатку увійдіть у застосунок.');
        return false;
      }

      beginOperation();
      setError(null);

      try {
        await mockFleetService.rejectUrgentTrip(
          currentUser.id,
          tripId,
          reason,
          comment,
        );
        applySnapshot(await mockFleetService.getSnapshot());
        return true;
      } catch (nextError) {
        setError(getErrorMessage(nextError));
        return false;
      } finally {
        finishOperation();
      }
    },
    [applySnapshot, beginOperation, currentUser, finishOperation],
  );

  const advanceTrip = useCallback(
    async (tripId: string) => {
      if (!currentUser) {
        setError('Спочатку увійдіть у застосунок.');
        return false;
      }

      beginOperation();
      setError(null);

      try {
        await mockFleetService.advanceTrip(currentUser.id, tripId);
        applySnapshot(await mockFleetService.getSnapshot());
        return true;
      } catch (nextError) {
        setError(getErrorMessage(nextError));
        return false;
      } finally {
        finishOperation();
      }
    },
    [applySnapshot, beginOperation, currentUser, finishOperation],
  );

  const reportBreakdown = useCallback(
    async (shiftId: string, reason: BreakdownReason, comment?: string) => {
      if (!currentUser) {
        setError('Спочатку увійдіть у застосунок.');
        return false;
      }

      beginOperation();
      setError(null);

      try {
        await mockFleetService.reportBreakdown(
          currentUser.id,
          shiftId,
          reason,
          comment,
        );
        applySnapshot(await mockFleetService.getSnapshot());
        return true;
      } catch (nextError) {
        setError(getErrorMessage(nextError));
        return false;
      } finally {
        finishOperation();
      }
    },
    [applySnapshot, beginOperation, currentUser, finishOperation],
  );

  const clearError = useCallback(() => setError(null), []);

  const value = useMemo<FleetContextValue>(
    () => ({
      users,
      vehicles,
      shifts,
      trips,
      currentUser,
      isReady,
      isBusy,
      error,
      signIn,
      signOut,
      refresh,
      startShift,
      endShift,
      acceptUrgentTrip,
      rejectUrgentTrip,
      advanceTrip,
      reportBreakdown,
      clearError,
    }),
    [
      clearError,
      acceptUrgentTrip,
      advanceTrip,
      currentUser,
      endShift,
      error,
      isBusy,
      isReady,
      refresh,
      rejectUrgentTrip,
      reportBreakdown,
      shifts,
      signIn,
      signOut,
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
