import type { ApiError, DriverService, RealtimeBatch, RealtimeResource } from '@project-fleet/api-client';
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
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import {
  getDriverInAppNotifications,
  getNextDriverTripReminderDelay,
} from '@/features/driver/driverInAppNotifications';
import {
  createAuthRequiredError,
  normalizeApiError,
} from '@/services/api/normalizeApiError';
import type { FleetSnapshot } from '@/services/fleet/types';
import { useAppServices } from './AppServicesProvider';
import { useAuth } from '@/state/AuthProvider';
import { AsyncSessionScope } from '@/state/AsyncSessionScope';
import { canBootstrapFleetWorkspace } from '@/state/fleetBootstrapPolicy';
import { useInAppNotifications } from '@/state/InAppNotificationsProvider';
import { DriverBootstrapCoordinator } from './DriverBootstrapCoordinator';
import { canRefreshDriverPlan } from './driverRealtimeRefreshPolicy';
import { DriverCommandReconciliation } from './DriverCommandReconciliation';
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
  getNotificationSnapshot(): FleetSnapshot | null;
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
  getBootstrapResourceVersions?(snapshot: FleetSnapshot): readonly RealtimeResource[];
  refreshOrderSnapshot?(previous: FleetSnapshot): Promise<FleetSnapshot | null>;
};

export function FleetProvider({
  children,
  service,
}: {
  children: ReactNode;
  service: DriverService;
}) {
  const { currentUser } = useAuth();
  const scopeKey = JSON.stringify([
    currentUser?.id ?? null,
    currentUser?.role ?? null,
  ]);
  return (
    <SessionFleetProvider key={scopeKey} service={service}>
      {children}
    </SessionFleetProvider>
  );
}

function SessionFleetProvider({
  children,
  service,
}: {
  children: ReactNode;
  service: DriverService;
}) {
  const { currentUser } = useAuth();
  const { realtime } = useAppServices();
  const currentUserId = currentUser?.id;
  const currentUserRole = currentUser?.role;
  const { consumeNotification, presentationLifecycle, publishNotification } = useInAppNotifications();
  const bootstrapService = service as BootstrapCapableDriverService;
  const [users, setUsers] = useState<FleetUser[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [shifts, setShifts] = useState<DriverShift[]>([]);
  const [trips, setTrips] = useState<DriverTrip[]>([]);
  const [isReady, setIsReady] = useState(false);
  const [pendingOperations, setPendingOperations] = useState(0);
  const [error, setError] = useState<ApiError | null>(null);
  const previousSnapshotRef = useRef<FleetSnapshot | null>(null);
  const localMutationInFlightRef = useRef(false);
  const reminderBaselineDriverIdRef = useRef<string | null>(null);
  const snapshotRequestsRef = useRef(new WeakMap<FleetSnapshot, { generation: number; sequence: number }>());
  const snapshotSequenceRef = useRef(0);
  const appliedSnapshotSequenceRef = useRef(0);
  const [sessionScope] = useState(() => new AsyncSessionScope());
  const isBusy = pendingOperations > 0;
  const commandReconciliation = useMemo(() => new DriverCommandReconciliation<FleetSnapshot>(
    snapshot => bootstrapService.getBootstrapResourceVersions?.(snapshot) ?? [],
  ), [bootstrapService]);

  useLayoutEffect(() => {
    sessionScope.activate();
    return () => {
      sessionScope.deactivate();
    };
  }, [sessionScope]);

  const getSessionBootstrapState = useCallback(
    async () => {
      const generation = presentationLifecycle.generation;
      const sequence = ++snapshotSequenceRef.current;
      const snapshot = await sessionScope.run(() => service.getBootstrapState());
      snapshotRequestsRef.current.set(snapshot, { generation, sequence });
      return snapshot;
    },
    [presentationLifecycle, service, sessionScope],
  );

  const [bootstrapCoordinator] = useState(() => new DriverBootstrapCoordinator<FleetSnapshot>());
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background' || state === 'inactive') bootstrapCoordinator.clear();
    });
    return () => { subscription.remove(); bootstrapCoordinator.clear(); };
  }, [bootstrapCoordinator, service]);

  const getInitialBootstrapState = useCallback(() => currentUser?.role === 'driver'
    ? bootstrapCoordinator.initial(presentationLifecycle.generation, getSessionBootstrapState)
    : getSessionBootstrapState(), [bootstrapCoordinator, currentUser?.role, getSessionBootstrapState, presentationLifecycle]);

  const getBaselineBootstrapState = useCallback(() => currentUser?.role === 'driver'
    ? bootstrapCoordinator.baseline(presentationLifecycle.generation, Boolean(realtime && previousSnapshotRef.current), getSessionBootstrapState)
    : getSessionBootstrapState(), [bootstrapCoordinator, currentUser?.role, getSessionBootstrapState, presentationLifecycle, realtime]);

  const getPostCommandBootstrapState = useCallback(() => commandReconciliation.track(
    getSessionBootstrapState(), presentationLifecycle.generation,
  ), [commandReconciliation, getSessionBootstrapState, presentationLifecycle]);

  const claimSnapshot = useCallback((snapshot: FleetSnapshot) => {
    const request = snapshotRequestsRef.current.get(snapshot);
    if (request && request.generation !== presentationLifecycle.generation) return false;
    if (request && request.sequence < appliedSnapshotSequenceRef.current) return false;
    if (request) appliedSnapshotSequenceRef.current = request.sequence;
    return true;
  }, [presentationLifecycle]);

  useLayoutEffect(() => presentationLifecycle.register('fleet', async () => {
    if (!canBootstrapFleetWorkspace(currentUser?.role ?? null, bootstrapService.bootstrapRoles)) return;
    const snapshot = await getBaselineBootstrapState();
    // Keep urgent pending trips in state: only their optional banner is muted.
    if (!claimSnapshot(snapshot)) return;
    previousSnapshotRef.current = snapshot;
    setUsers(snapshot.users);
    setVehicles(snapshot.vehicles);
    setShifts(snapshot.shifts);
    setTrips(snapshot.trips);
    if (currentUser?.role === 'driver') {
      for (const notification of getDriverInAppNotifications(snapshot, snapshot, currentUser.id)) {
        if (notification.id.startsWith('driver:trip-reminder:')) consumeNotification(notification.id);
      }
    }
    setError(null);
    setIsReady(true);
  }), [bootstrapService.bootstrapRoles, claimSnapshot, consumeNotification, currentUser, getBaselineBootstrapState, presentationLifecycle]);

  const beginOperation = useCallback(
    () => setPendingOperations((current) => current + 1),
    [],
  );
  const finishOperation = useCallback(
    () => setPendingOperations((current) => Math.max(0, current - 1)),
    [],
  );

  const applySnapshot = useCallback(
    (
      snapshot: FleetSnapshot,
      { announce = false }: { announce?: boolean } = {},
    ) => {
      if (!sessionScope.isActive || !claimSnapshot(snapshot)) return;
      const previousSnapshot = previousSnapshotRef.current;
      if (
        announce
        && snapshotRequestsRef.current.get(snapshot)?.generation === presentationLifecycle.generation
        && previousSnapshot
        && currentUserRole === 'driver' && currentUserId
      ) {
        for (const notification of getDriverInAppNotifications(
          previousSnapshot,
          snapshot,
          currentUserId,
        )) {
          publishNotification(notification);
        }
      }

      previousSnapshotRef.current = snapshot;
      setUsers(snapshot.users);
      setVehicles(snapshot.vehicles);
      setShifts(snapshot.shifts);
      setTrips(snapshot.trips);
    },
    [claimSnapshot, currentUserId, currentUserRole, presentationLifecycle, publishNotification, sessionScope],
  );

  useEffect(() => {
    previousSnapshotRef.current = null;
    localMutationInFlightRef.current = false;
    reminderBaselineDriverIdRef.current = null;
  }, [currentUser?.id]);

  useEffect(() => {
    if (currentUser?.role !== 'driver') {
      return undefined;
    }

    let appState: AppStateStatus = AppState.currentState;
    let reminderTimer: ReturnType<typeof setTimeout> | null = null;

    const clearReminderTimer = () => {
      if (reminderTimer) {
        clearTimeout(reminderTimer);
        reminderTimer = null;
      }
    };

    const publishDuePlannedTripReminders = () => {
      if (!sessionScope.isActive) return;
      if (appState !== 'active') return;
      const snapshot = previousSnapshotRef.current;
      if (!snapshot) return;

      for (const notification of getDriverInAppNotifications(
        snapshot,
        snapshot,
        currentUser.id,
      )) {
        if (notification.id.startsWith('driver:trip-reminder:')) {
          publishNotification(notification);
        }
      }
    };

    const scheduleNextPlannedTripReminder = () => {
      clearReminderTimer();
      if (appState !== 'active') return;

      const delay = getNextDriverTripReminderDelay(trips);
      if (delay === null) return;

      reminderTimer = setTimeout(() => {
        reminderTimer = null;
        publishDuePlannedTripReminders();
        scheduleNextPlannedTripReminder();
      }, delay);
    };

    const synchronizePlannedTripReminders = ({
      publishDue = false,
    }: { publishDue?: boolean } = {}) => {
      if (appState !== 'active') return;
      if (publishDue) {
        publishDuePlannedTripReminders();
      }
      scheduleNextPlannedTripReminder();
    };

    // Publish already-due reminders once after the driver's initial REST
    // baseline. Subsequent trip-list changes only reschedule the clock. This
    // prevents a newly assigned trip inside the one-hour window from showing
    // "Новий плановий рейс" and an immediate reminder back-to-back.
    const hasSnapshot = previousSnapshotRef.current !== null;
    const needsBaselineReminder = hasSnapshot
      && reminderBaselineDriverIdRef.current !== currentUser.id;
    if (needsBaselineReminder) {
      reminderBaselineDriverIdRef.current = currentUser.id;
    }
    synchronizePlannedTripReminders({ publishDue: needsBaselineReminder });
    const subscription = AppState.addEventListener('change', (nextState) => {
      appState = nextState;
      if (nextState === 'active') {
        synchronizePlannedTripReminders({ publishDue: true });
      } else {
        clearReminderTimer();
      }
    });

    return () => {
      subscription.remove();
      clearReminderTimer();
    };
  }, [currentUser, publishNotification, sessionScope, trips]);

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
      // An explicit refresh (including a push tap) is already a reason to
      // read now. Let it satisfy the resume baseline instead of waiting up
      // to 1.5 seconds for Socket.IO and then repeating the same HTTP work.
      const snapshot = currentUser.role === 'driver'
        ? await bootstrapCoordinator.resync(presentationLifecycle.generation, getSessionBootstrapState)
        : await getSessionBootstrapState();
      applySnapshot(snapshot, { announce: true });
    } catch (nextError) {
      setError(normalizeApiError(nextError));
    } finally {
      finishOperation();
      setIsReady(true);
    }
  }, [applySnapshot, beginOperation, bootstrapCoordinator, bootstrapService, currentUser, finishOperation, getSessionBootstrapState, presentationLifecycle]);

  useEffect(() => {
    let isCancelled = false;

    const synchronizeFleet = async () => {
      await Promise.resolve();
      if (isCancelled) {
        return;
      }

      if (!canBootstrapFleetWorkspace(currentUserRole ?? null, bootstrapService.bootstrapRoles)) {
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
        const snapshot = await getInitialBootstrapState();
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
  }, [applySnapshot, bootstrapService, currentUserId, currentUserRole, getInitialBootstrapState, service, realtime]);

  useEffect(() => {
    const pollable = service as DriverService & { pollingIntervalMs?: number };
    if (
      realtime ||
      !pollable.pollingIntervalMs ||
      !canBootstrapFleetWorkspace(currentUser?.role ?? null, bootstrapService.bootstrapRoles)
    ) {
      return undefined;
    }
    const timer = setInterval(() => {
      void getSessionBootstrapState().then((snapshot) => {
        // A polling request can finish between the driver's transition
        // command and its own authoritative reload. In that window a locally
        // completed trip has already disappeared from HTTP and must not be
        // mistaken for a cancellation made by the logist.
        const announce = !localMutationInFlightRef.current;
        applySnapshot(snapshot, { announce });
      }).catch(() => {
        // Keep the last usable shared snapshot during a temporary server outage.
      });
    }, pollable.pollingIntervalMs);
    return () => clearInterval(timer);
  }, [applySnapshot, bootstrapService, currentUser, getSessionBootstrapState, service, realtime]);

  const getRealtimeSnapshot = useCallback(async (batch: RealtimeBatch) => {
    if (batch.resync && currentUser?.role === 'driver') {
      return bootstrapCoordinator.resync(presentationLifecycle.generation, getSessionBootstrapState);
    }
    const previous = previousSnapshotRef.current;
    if (previous && !localMutationInFlightRef.current && bootstrapService.refreshOrderSnapshot
      && canRefreshDriverPlan(batch, bootstrapService.getBootstrapResourceVersions?.(previous) ?? [])) {
      const generation = presentationLifecycle.generation;
      const sequence = ++snapshotSequenceRef.current;
      try {
        const snapshot = await sessionScope.run(() => bootstrapService.refreshOrderSnapshot!(previous));
        if (snapshot) {
          snapshotRequestsRef.current.set(snapshot, { generation, sequence });
          return snapshot;
        }
      } catch {
        // A changed shift or failed partial read needs full recovery, not a stale plan.
      }
    }
    return getSessionBootstrapState();
  }, [bootstrapCoordinator, bootstrapService, currentUser?.role, getSessionBootstrapState, presentationLifecycle, sessionScope]);

  useEffect(() => {
    if (!realtime || currentUser?.role !== 'driver') return;
    return realtime.subscribe(async (batch) => {
      if (!batch.resync && !batch.resources.some((resource) => ['order', 'vehicle', 'user', 'shift', 'trip', 'driver_trip', 'assignment'].includes(resource.kind))) return;
      const generation = presentationLifecycle.generation;
      if (await commandReconciliation.hasReconciled(batch, generation)
        && generation === presentationLifecycle.generation) return;
      const snapshot = await getRealtimeSnapshot(batch);
      applySnapshot(snapshot, { announce: !localMutationInFlightRef.current });
    });
  }, [realtime, currentUser?.id, currentUser?.role, getRealtimeSnapshot, applySnapshot, commandReconciliation, presentationLifecycle]);

  useEffect(() => {
    const subscribable = service as DriverService & {
      subscribe?: (listener: () => void) => () => void;
    };
    return subscribable.subscribe?.(() => {
      if (!canBootstrapFleetWorkspace(currentUser?.role ?? null, bootstrapService.bootstrapRoles)) {
        return;
      }
      const announce = !localMutationInFlightRef.current;
      void getSessionBootstrapState().then((snapshot) => {
        applySnapshot(snapshot, { announce });
      }).catch(() => {
        // A regular refresh will surface a transport error; a mock event must
        // never erase a still usable Fleet snapshot.
      });
    }) ?? undefined;
  }, [applySnapshot, bootstrapService, currentUser, getSessionBootstrapState, service, realtime]);

  const startShift = useCallback(
    async (vehicleId: string) => {
      if (!currentUser) {
        setError(createAuthRequiredError());
        return false;
      }

      beginOperation();
      setError(null);
      localMutationInFlightRef.current = true;

      try {
        await service.startShift(vehicleId);
        applySnapshot(await getPostCommandBootstrapState());
        return true;
      } catch (nextError) {
        setError(normalizeApiError(nextError));
        return false;
      } finally {
        localMutationInFlightRef.current = false;
        finishOperation();
      }
    },
    [applySnapshot, beginOperation, currentUser, finishOperation, getPostCommandBootstrapState, service],
  );

  const endShift = useCallback(
    async (shiftId: string) => {
      if (!currentUser) {
        setError(createAuthRequiredError());
        return false;
      }

      beginOperation();
      setError(null);
      localMutationInFlightRef.current = true;

      try {
        await service.endShift(shiftId);
        applySnapshot(await getPostCommandBootstrapState());
        return true;
      } catch (nextError) {
        setError(normalizeApiError(nextError));
        return false;
      } finally {
        localMutationInFlightRef.current = false;
        finishOperation();
      }
    },
    [applySnapshot, beginOperation, currentUser, finishOperation, getPostCommandBootstrapState, service],
  );

  const endShiftAndLogout = useCallback(
    async (shiftId: string) => {
      if (!currentUser) {
        setError(createAuthRequiredError());
        return false;
      }

      beginOperation();
      setError(null);
      localMutationInFlightRef.current = true;

      try {
        await service.endShiftAndLogout(shiftId);
        return true;
      } catch (nextError) {
        setError(normalizeApiError(nextError));
        return false;
      } finally {
        localMutationInFlightRef.current = false;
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
      localMutationInFlightRef.current = true;

      try {
        await service.acceptUrgentTrip(tripId);
        applySnapshot(await getPostCommandBootstrapState());
        return true;
      } catch (nextError) {
        setError(normalizeApiError(nextError));
        return false;
      } finally {
        localMutationInFlightRef.current = false;
        finishOperation();
      }
    },
    [applySnapshot, beginOperation, currentUser, finishOperation, getPostCommandBootstrapState, service],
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
      localMutationInFlightRef.current = true;

      try {
        await service.rejectUrgentTrip(tripId, reason, comment);
        applySnapshot(await getPostCommandBootstrapState());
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
        localMutationInFlightRef.current = false;
        finishOperation();
      }
    },
    [applySnapshot, beginOperation, currentUser, finishOperation, getPostCommandBootstrapState, service],
  );

  const reportUrgentTripVehicleProblem = useCallback(
    async (tripId: string, reason: BreakdownReason, comment?: string) => {
      if (!currentUser) {
        setError(createAuthRequiredError());
        return false;
      }

      beginOperation();
      setError(null);
      localMutationInFlightRef.current = true;

      try {
        const completedShift = await service.reportUrgentTripVehicleProblem(
          tripId,
          reason,
          comment,
        );

        try {
          applySnapshot(await getPostCommandBootstrapState());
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
        localMutationInFlightRef.current = false;
        finishOperation();
      }
    },
    [
      applySnapshot,
      beginOperation,
      currentUser,
      finishOperation,
      getPostCommandBootstrapState,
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
      localMutationInFlightRef.current = true;

      try {
        await service.advanceTrip(tripId);
        applySnapshot(await getPostCommandBootstrapState());
        return true;
      } catch (nextError) {
        setError(normalizeApiError(nextError));
        return false;
      } finally {
        localMutationInFlightRef.current = false;
        finishOperation();
      }
    },
    [applySnapshot, beginOperation, currentUser, finishOperation, getPostCommandBootstrapState, service],
  );

  const reportBreakdown = useCallback(
    async (shiftId: string, reason: BreakdownReason, comment?: string) => {
      if (!currentUser) {
        setError(createAuthRequiredError());
        return false;
      }

      beginOperation();
      setError(null);
      localMutationInFlightRef.current = true;

      try {
        const completedShift = await service.reportBreakdown(
          shiftId,
          reason,
          comment,
        );

        try {
          applySnapshot(await getPostCommandBootstrapState());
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
        localMutationInFlightRef.current = false;
        finishOperation();
      }
    },
    [
      applySnapshot,
      beginOperation,
      currentUser,
      finishOperation,
      getPostCommandBootstrapState,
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
      getNotificationSnapshot: () => previousSnapshotRef.current,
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
