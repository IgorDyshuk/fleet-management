import {
  getAuthUserDisplayName,
  type BreakdownReason,
  type DriverTrip,
  type UrgentRejectionReason,
  type VehicleOperationalStatus,
} from '@project-fleet/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type LayoutChangeEvent,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  interpolateColor,
  ReduceMotion,
  SlideInLeft,
  SlideInRight,
  SlideOutLeft,
  SlideOutRight,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/ActionButton';
import { InAppSoundSettingsCard } from '@/components/InAppSoundSettingsCard';
import { PushNotificationSettingsCard } from '@/components/PushNotificationSettingsCard';
import {
  APP_PAGE_TRANSITION_DURATION_MS,
  APP_PAGE_TRANSITION_EASING,
} from '@/constants/motion';
import { colors, shadows } from '@/constants/theme';
import { breakdownReasonOptions } from '@/features/fleet/breakdownReasons';
import { subscribeToDriverPlannedAssignmentModal } from '@/features/driver/driverPlannedAssignmentIntent';
import { subscribeToDriverUrgentAssignmentModal } from '@/features/driver/driverUrgentAssignmentIntent';
import { useAuth } from '@/state/AuthProvider';
import { useAppError } from '@/state/AppErrorProvider';
import { useFleet } from '@/state/FleetProvider';

import { ConfirmModal } from './components/ConfirmModal';
import { DriverModal } from './components/DriverModal';
import { PlanList } from './components/PlanList';
import { ReasonPickerModal } from './components/ReasonPickerModal';
import { ShiftPanel } from './components/ShiftPanel';
import { SignOutModal } from './components/SignOutModal';
import { TripCard } from './components/TripCard';
import { TripDetailsModal } from './components/TripDetailsModal';
import { UrgentTripModal } from './components/UrgentTripModal';
import { UrgentTripAlert } from './UrgentTripAlert';
import { useUrgentCountdown } from './useUrgentCountdown';
import {
  getCurrentTrip,
  getDriverTrips,
  getOtherVehicles,
  getPendingUrgentTrip,
  getPlanTrips,
  getShiftEndBlockingReason,
  isVehicleAvailable,
} from './driverSelectors';
import {
  getUrgentTripForModal,
  isRemoteUrgentAssignmentCancellation,
  isUrgentModalVisible,
  type ClosingUrgentTrip,
} from './driverUrgentModalLifecycle';
import { tripActionCopy } from './driverUtils';

type DriverTab = 'trips' | 'shift';

const TAB_BAR_GAP = 4;
const TAB_BAR_PADDING = 5;
const PAGE_ENTER_FROM_LEFT = SlideInLeft.duration(
  APP_PAGE_TRANSITION_DURATION_MS,
)
  .easing(APP_PAGE_TRANSITION_EASING)
  .reduceMotion(ReduceMotion.System);
const PAGE_ENTER_FROM_RIGHT = SlideInRight.duration(
  APP_PAGE_TRANSITION_DURATION_MS,
)
  .easing(APP_PAGE_TRANSITION_EASING)
  .reduceMotion(ReduceMotion.System);
const PAGE_EXIT_TO_LEFT = SlideOutLeft.duration(
  APP_PAGE_TRANSITION_DURATION_MS,
)
  .easing(APP_PAGE_TRANSITION_EASING)
  .reduceMotion(ReduceMotion.System);
const PAGE_EXIT_TO_RIGHT = SlideOutRight.duration(
  APP_PAGE_TRANSITION_DURATION_MS,
)
  .easing(APP_PAGE_TRANSITION_EASING)
  .reduceMotion(ReduceMotion.System);

interface DriverTabIconProps {
  fallback: string;
  name: SymbolViewProps['name'];
  progress: SharedValue<number>;
  tabIndex: 0 | 1;
}

function DriverTabIcon({
  fallback,
  name,
  progress,
  tabIndex,
}: DriverTabIconProps) {
  const activeStyle = useAnimatedStyle(() => ({
    opacity: tabIndex === 0 ? 1 - progress.value : progress.value,
  }));
  const inactiveStyle = useAnimatedStyle(() => ({
    opacity: tabIndex === 0 ? progress.value : 1 - progress.value,
  }));

  return (
    <View style={styles.tabIcon}>
      <Animated.View style={[styles.tabIconLayer, inactiveStyle]}>
        <SymbolView
          fallback={<Text style={styles.tabIconFallback}>{fallback}</Text>}
          name={name}
          size={17}
          tintColor={colors.textSecondary}
        />
      </Animated.View>
      <Animated.View style={[styles.tabIconLayer, activeStyle]}>
        <SymbolView
          fallback={
            <Text style={[styles.tabIconFallback, styles.tabIconFallbackActive]}>
              {fallback}
            </Text>
          }
          name={name}
          size={17}
          tintColor={colors.onPrimary}
        />
      </Animated.View>
    </View>
  );
}

const statusCopy: Record<VehicleOperationalStatus, string> = {
  ready: 'Готовий до роботи',
  sanitation: 'Санітарна обробка',
  repair: 'Автомобіль у ремонті',
  inactive: 'Автомобіль неактивний',
};

export function DriverScreen() {
  const insets = useSafeAreaInsets();
  const { width: viewportWidth } = useWindowDimensions();
  const notificationParams = useLocalSearchParams<{
    notificationId?: string | string[];
    tripId?: string | string[];
    tab?: string | string[];
  }>();
  const {
    currentUser,
    isBusy: isAuthBusy,
    signOut,
    completeExternalSignOut,
    clearError: clearAuthError,
  } = useAuth();
  const { reportInfo } = useAppError();
  const {
    users,
    vehicles,
    shifts,
    trips,
    isBusy: isFleetBusy,
    refresh: refreshFleet,
    startShift,
    endShift,
    endShiftAndLogout,
    acceptUrgentTrip,
    rejectUrgentTrip,
    reportUrgentTripVehicleProblem,
    advanceTrip,
    reportBreakdown,
    clearError,
  } = useFleet();
  const isBusy = isAuthBusy || isFleetBusy;
  const [isRefreshingVehicles, setIsRefreshingVehicles] = useState(false);
  const vehicleRefreshInFlight = useRef(false);
  const refreshVehicles = useCallback(async () => {
    if (vehicleRefreshInFlight.current) return;
    vehicleRefreshInFlight.current = true;
    setIsRefreshingVehicles(true);
    try {
      await refreshFleet();
    } finally {
      vehicleRefreshInFlight.current = false;
      setIsRefreshingVehicles(false);
    }
  }, [refreshFleet]);

  const [activeTab, setActiveTab] = useState<DriverTab>('trips');
  const [tabBarWidth, setTabBarWidth] = useState(0);
  const tabProgress = useSharedValue(0);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [showStartConfirmation, setShowStartConfirmation] = useState(false);
  const [keysConfirmed, setKeysConfirmed] = useState(false);
  const [tripToAdvance, setTripToAdvance] = useState<DriverTrip | null>(null);
  const [tripToInspect, setTripToInspect] = useState<DriverTrip | null>(null);
  const [pendingDriverPlannedAssignmentTripId, setPendingDriverPlannedAssignmentTripId] =
    useState<string | null>(null);
  const [showEndShift, setShowEndShift] = useState(false);
  const [showSignOut, setShowSignOut] = useState(false);
  const pendingSignOut = useRef<'end_shift' | 'preserve_shift' | null>(null);
  const [isClosingSignOut, setIsClosingSignOut] = useState(false);
  const [signOutAcknowledged, setSignOutAcknowledged] = useState(false);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [showBreakdownConfirmation, setShowBreakdownConfirmation] = useState(false);
  const [openBreakdownConfirmationAfterClose, setOpenBreakdownConfirmationAfterClose] =
    useState(false);
  const [returnToBreakdownPickerAfterClose, setReturnToBreakdownPickerAfterClose] =
    useState(false);
  const [breakdownReason, setBreakdownReason] = useState<BreakdownReason | null>(null);
  const [breakdownComment, setBreakdownComment] = useState('');
  const [dismissedShiftNoticeId, setDismissedShiftNoticeId] = useState<string | null>(null);
  const [urgentModalMinimized, setUrgentModalMinimized] = useState(false);
  const [closingUrgentTrip, setClosingUrgentTrip] =
    useState<ClosingUrgentTrip | null>(null);
  const previousUrgentTripId = useRef<string | null>(null);
  const openedInAppNotificationId = useRef<string | null>(null);
  // HTTP hides a locally closed urgent trip immediately. Preserve its local
  // decision identity after the closing animation, otherwise the absence of
  // the trip before its deadline looks identical to a remote logist
  // cancellation.
  const locallyDecidedUrgentTripIds = useRef(new Set<string>());

  useEffect(() => {
    return subscribeToDriverPlannedAssignmentModal((tripId) => {
      setPendingDriverPlannedAssignmentTripId(tripId);
    });
  }, []);

  useEffect(() => {
    tabProgress.value = withTiming(activeTab === 'shift' ? 1 : 0, {
      duration: APP_PAGE_TRANSITION_DURATION_MS,
      easing: APP_PAGE_TRANSITION_EASING,
      reduceMotion: ReduceMotion.System,
    });
  }, [activeTab, tabProgress]);

  const tabPagesAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -tabProgress.value * viewportWidth }],
  }));

  const tabSelectionAnimatedStyle = useAnimatedStyle(() => {
    const availableWidth = Math.max(
      tabBarWidth - TAB_BAR_PADDING * 2 - TAB_BAR_GAP,
      0,
    );
    const tabWidth = availableWidth / 2;

    return {
      width: tabWidth,
      transform: [
        { translateX: tabProgress.value * (tabWidth + TAB_BAR_GAP) },
      ],
    };
  });

  const tripsTabTextAnimatedStyle = useAnimatedStyle(() => ({
    color: interpolateColor(
      tabProgress.value,
      [0, 1],
      [colors.onPrimary, colors.textSecondary],
    ),
  }));

  const shiftTabTextAnimatedStyle = useAnimatedStyle(() => ({
    color: interpolateColor(
      tabProgress.value,
      [0, 1],
      [colors.textSecondary, colors.onPrimary],
    ),
  }));

  const rememberTabBarLayout = useCallback((event: LayoutChangeEvent) => {
    setTabBarWidth(event.nativeEvent.layout.width);
  }, []);

  const activeShifts = useMemo(
    () => shifts.filter((shift) => shift.status === 'active'),
    [shifts],
  );
  const currentShift = activeShifts.find(
    (shift) => shift.driverId === currentUser?.id,
  );
  const currentVehicle = vehicles.find(
    (vehicle) => vehicle.id === currentShift?.vehicleId,
  );
  const hasActiveDriverPage = Boolean(currentShift && currentVehicle);
  const [previousHasActiveDriverPage, setPreviousHasActiveDriverPage] =
    useState(hasActiveDriverPage);
  const [hasChangedDriverPage, setHasChangedDriverPage] = useState(false);

  if (hasActiveDriverPage !== previousHasActiveDriverPage) {
    setPreviousHasActiveDriverPage(hasActiveDriverPage);
    setHasChangedDriverPage(true);
  }

  const lastDriverShift = shifts.find((shift) => shift.driverId === currentUser?.id);
  const driverTrips = useMemo(
    () => getDriverTrips(trips, currentShift),
    [currentShift, trips],
  );

  const notificationId = Array.isArray(notificationParams.notificationId)
    ? notificationParams.notificationId[0]
    : notificationParams.notificationId;
  const notificationTripId = Array.isArray(notificationParams.tripId)
    ? notificationParams.tripId[0]
    : notificationParams.tripId;
  const notificationTab = (Array.isArray(notificationParams.tab)
    ? notificationParams.tab[0]
    : notificationParams.tab) === 'shift'
    ? 'shift'
    : 'trips';

  useEffect(() => {
    if (!notificationId || openedInAppNotificationId.current === notificationId) {
      return;
    }

    const notificationTrip = notificationTripId
      ? trips.find((trip) => trip.id === notificationTripId) ?? null
      : null;
    if (notificationTripId && !notificationTrip) {
      return;
    }

    const timer = setTimeout(() => {
      openedInAppNotificationId.current = notificationId;
      setActiveTab(notificationTab);
      if (notificationTrip?.priority === 'urgent' && notificationTrip.status === 'pending_driver') {
        setTripToInspect(null);
        setUrgentModalMinimized(false);
      } else if (notificationTrip) {
        setTripToInspect(notificationTrip);
      }
    }, 0);

    return () => clearTimeout(timer);
  }, [notificationId, notificationTab, notificationTripId, trips]);

  useEffect(() => {
    if (!pendingDriverPlannedAssignmentTripId) {
      return;
    }

    const assignedTrip = trips.find(
      (trip) => trip.id === pendingDriverPlannedAssignmentTripId,
    );
    if (!assignedTrip) {
      return;
    }

    const timer = setTimeout(() => {
      // The driver workspace is already mounted; open planned-trip details
      // in place without adding another workspace to the navigation stack.
      setTripToInspect(assignedTrip);
      setPendingDriverPlannedAssignmentTripId(null);
    }, 0);

    return () => clearTimeout(timer);
  }, [
    pendingDriverPlannedAssignmentTripId,
    trips,
  ]);

  const pendingUrgent = getPendingUrgentTrip(driverTrips);

  useEffect(() => subscribeToDriverUrgentAssignmentModal(() => {
    setActiveTab('trips');
    setTripToInspect(null);
    setUrgentModalMinimized(false);
  }), []);

  const lastPendingUrgentTrip = useRef<DriverTrip | null>(pendingUrgent ?? null);
  const remoteCancellationNoticeTripId = useRef<string | null>(null);

  useEffect(() => {
    if (pendingUrgent) {
      lastPendingUrgentTrip.current = pendingUrgent;
    }
  }, [pendingUrgent]);

  useEffect(() => {
    if (pendingUrgent || closingUrgentTrip) {
      return;
    }

    const previousTrip = lastPendingUrgentTrip.current;
    const currentTrip = previousTrip
      // `driverTrips` intentionally hides closed statuses from the driver's
      // plan. Keep the raw fleet snapshot here so a mock `cancelled` trip can
      // distinguish a remote logist cancellation from a local rejection or
      // timeout (`rejected`).
      ? trips.find((trip) => trip.id === previousTrip.id) ?? null
      : null;
    if (
      !isRemoteUrgentAssignmentCancellation(
        previousTrip,
        currentTrip,
        Boolean(previousTrip && locallyDecidedUrgentTripIds.current.has(previousTrip.id)),
      )
      || remoteCancellationNoticeTripId.current === previousTrip?.id
    ) {
      return;
    }

    remoteCancellationNoticeTripId.current = previousTrip?.id ?? null;
    reportInfo({
      title: 'Замовлення скасовано',
      message: `Замовлення ${previousTrip?.orderNumber ?? ''} скасовано логістом.`,
    });
  }, [closingUrgentTrip, pendingUrgent, reportInfo, trips]);

  useEffect(() => {
    const nextTripId = pendingUrgent?.id ?? null;
    if (nextTripId !== previousUrgentTripId.current) {
      previousUrgentTripId.current = nextTripId;
      setUrgentModalMinimized(false);
    }
  }, [pendingUrgent?.id]);

  const observedPendingUrgent = useRef<DriverTrip | null>(pendingUrgent ?? null);
  const [retainedPendingUrgent, setRetainedPendingUrgent] =
    useState<DriverTrip | null>(pendingUrgent ?? null);

  useEffect(() => {
    if (pendingUrgent?.id === observedPendingUrgent.current?.id) {
      return;
    }

    observedPendingUrgent.current = pendingUrgent ?? null;
    const timer = setTimeout(() => {
      if (pendingUrgent) {
        setRetainedPendingUrgent(pendingUrgent);
        return;
      }

      if (closingUrgentTrip?.animationComplete) {
        setClosingUrgentTrip(null);
        setRetainedPendingUrgent(null);
        return;
      }

      if (retainedPendingUrgent && !closingUrgentTrip) {
        // A logist can cancel the offer on another device. Prepare closing in
        // an effect after observing its removal in the same render cycle, so
        // no state is changed during render and the already mounted modal can
        // animate out normally.
        setClosingUrgentTrip({
          animationComplete: false,
          trip: retainedPendingUrgent,
          // Keep the modal mounted for one render. The next effect flips
          // visibility and lets DriverModal start its controlled close.
          visible: true,
        });
      }
    }, 0);

    return () => clearTimeout(timer);
  }, [
    closingUrgentTrip,
    pendingUrgent,
    retainedPendingUrgent,
  ]);

  useEffect(() => {
    if (pendingUrgent || !closingUrgentTrip?.visible) {
      return undefined;
    }

    const timer = setTimeout(() => {
      setClosingUrgentTrip((current) => {
        if (!current || current.trip.id !== closingUrgentTrip.trip.id) {
          return current;
        }
        return { ...current, visible: false };
      });
    }, 0);

    return () => clearTimeout(timer);
  }, [closingUrgentTrip, pendingUrgent]);

  const urgentTripForModal = getUrgentTripForModal(
    pendingUrgent,
    closingUrgentTrip,
    retainedPendingUrgent,
  );
  const urgentSecondsLeft = useUrgentCountdown(urgentTripForModal);
  const urgentModalVisible = isUrgentModalVisible(
    pendingUrgent,
    closingUrgentTrip,
    retainedPendingUrgent,
  );

  const runUrgentDecision = useCallback(
    async (
      trip: DriverTrip,
      decision: () => Promise<boolean>,
      closeBeforeRequest = false,
    ) => {
      locallyDecidedUrgentTripIds.current.add(trip.id);
      setUrgentModalMinimized(false);
      setClosingUrgentTrip({
        animationComplete: false,
        trip,
        // The timeout is not a driver choice. Start the normal slide-out as
        // soon as the deadline is reached instead of holding a frozen 00:00
        // sheet while the timeout command and the next driver projection load.
        visible: !closeBeforeRequest,
      });

      const success = await decision();
      if (success) {
        if (!closeBeforeRequest) {
          setClosingUrgentTrip({
            animationComplete: false,
            trip,
            visible: false,
          });
        }
      } else if (!closeBeforeRequest) {
        locallyDecidedUrgentTripIds.current.delete(trip.id);
        setClosingUrgentTrip(null);
      }
      return success;
    },
    [],
  );

  const handleUrgentAccept = useCallback(() => {
    if (!urgentTripForModal) {
      return Promise.resolve(false);
    }
    return runUrgentDecision(urgentTripForModal, () =>
      acceptUrgentTrip(urgentTripForModal.id),
    );
  }, [acceptUrgentTrip, runUrgentDecision, urgentTripForModal]);

  const handleUrgentReject = useCallback(
    (reason: UrgentRejectionReason, comment?: string) => {
      if (!urgentTripForModal) {
        return Promise.resolve(false);
      }
      return runUrgentDecision(urgentTripForModal, () =>
        rejectUrgentTrip(urgentTripForModal.id, reason, comment),
      );
    },
    [rejectUrgentTrip, runUrgentDecision, urgentTripForModal],
  );

  const notifyBreakdownReported = useCallback(() => {
    reportInfo({
      title: 'Поломку передано логісту',
      message: 'Борт переведено в ремонт, а незавершені рейси повернуто логісту.',
    });
  }, [reportInfo]);

  const handleUrgentVehicleProblem = useCallback(
    async (reason: BreakdownReason, comment?: string) => {
      if (!urgentTripForModal) {
        return false;
      }
      const success = await runUrgentDecision(urgentTripForModal, () =>
        reportUrgentTripVehicleProblem(urgentTripForModal.id, reason, comment),
      );
      if (success) notifyBreakdownReported();
      return success;
    },
    [notifyBreakdownReported, reportUrgentTripVehicleProblem, runUrgentDecision, urgentTripForModal],
  );

  const handleUrgentModalClosed = useCallback(() => {
    if (!pendingUrgent) {
      setRetainedPendingUrgent(null);
    }
    setClosingUrgentTrip((current) => {
      if (!current || !pendingUrgent) {
        return null;
      }
      return { ...current, animationComplete: true };
    });
  }, [pendingUrgent]);

  const currentTrip = useMemo(() => getCurrentTrip(driverTrips), [driverTrips]);
  const planTrips = getPlanTrips(driverTrips, currentTrip);
  const shiftEndBlockingReason = getShiftEndBlockingReason(driverTrips);

  const selectedVehicle = vehicles.find(
    (vehicle) => vehicle.id === selectedVehicleId,
  );
  const currentFleetUser = users.find((user) => user.id === currentUser?.id);
  const lastVehicle = vehicles.find(
    (vehicle) => vehicle.id === currentFleetUser?.lastVehicleId,
  );
  const otherVehicles = getOtherVehicles(vehicles, lastVehicle?.id);
  const lastVehicleOccupiedShift = lastVehicle
    ? activeShifts.find((shift) => shift.vehicleId === lastVehicle.id)
    : undefined;
  const lastVehicleOccupiedBy = users.find(
    (user) => user.id === lastVehicleOccupiedShift?.driverId,
  );
  const lastVehicleAssignedDriver = lastVehicle?.assignedDriverId
    ? users.find((user) => user.id === lastVehicle.assignedDriverId)
    : undefined;
  const isLastVehicleAvailable = lastVehicle
    ? isVehicleAvailable(lastVehicle, activeShifts, currentUser?.id)
    : false;

  const handleExit = async () => {
    clearAuthError();
    if (
      await signOut({
        activeShiftHandling: 'none',
      })
    ) {
      router.replace('/(auth)/login');
    }
  };

  const openStartConfirmation = (vehicleId: string) => {
    clearError();
    setSelectedVehicleId(vehicleId);
    setKeysConfirmed(false);
    setShowStartConfirmation(true);
  };

  const confirmStartShift = async () => {
    if (!selectedVehicle || !keysConfirmed) {
      return;
    }

    if (await startShift(selectedVehicle.id)) {
      setShowStartConfirmation(false);
      setSelectedVehicleId(null);
      setKeysConfirmed(false);
      setActiveTab('trips');
    }
  };

  const closeStartConfirmation = () => {
    clearError();
    setShowStartConfirmation(false);
    setSelectedVehicleId(null);
    setKeysConfirmed(false);
  };

  const confirmAdvanceTrip = async () => {
    if (!tripToAdvance) {
      return;
    }

    if (await advanceTrip(tripToAdvance.id)) {
      setTripToAdvance(null);
    }
  };

  const confirmEndShift = async () => {
    if (!currentShift) {
      return;
    }

    const success = await endShift(currentShift.id);
    setShowEndShift(false);
    if (success) {
      setSelectedVehicleId(null);
      setKeysConfirmed(false);
      setActiveTab('trips');
    }
  };

  const openSignOut = () => {
    clearError();
    setSignOutAcknowledged(false);
    setShowSignOut(true);
  };

  const closeSignOut = () => {
    clearError();
    setSignOutAcknowledged(false);
    setShowSignOut(false);
  };

  const returnToTripsFromSignOut = () => {
    closeSignOut();
    setActiveTab('trips');
  };

  const signOutWithoutEndingShift = async () => {
    if (!signOutAcknowledged) {
      return false;
    }

    if (!currentShift) {
      return false;
    }

    clearAuthError();
    if (
      await signOut({
        activeShiftHandling: 'preserve',
        expectedActiveShiftId: currentShift.id,
      })
    ) {
      setShowSignOut(false);
      setSignOutAcknowledged(false);
      router.replace('/(auth)/login');
      return true;
    }
    return false;
  };

  const endShiftAndSignOut = async () => {
    if (!currentShift || shiftEndBlockingReason) {
      return false;
    }

    if (await endShiftAndLogout(currentShift.id)) {
      setShowSignOut(false);
      setSignOutAcknowledged(false);
      setSelectedVehicleId(null);
      setKeysConfirmed(false);
      await completeExternalSignOut();
      router.replace('/(auth)/login');
      return true;
    }
    return false;
  };

  const requestSignOutAfterClose = (action: 'end_shift' | 'preserve_shift') => {
    if (pendingSignOut.current || isBusy) return;
    if (action === 'preserve_shift' && !signOutAcknowledged) return;
    if (action === 'end_shift' && shiftEndBlockingReason) return;
    pendingSignOut.current = action;
    setIsClosingSignOut(true);
    setShowSignOut(false);
  };

  const finishSignOutClose = () => {
    const action = pendingSignOut.current;
    pendingSignOut.current = null;
    setIsClosingSignOut(false);
    if (!action) return;
    // The native sheet must leave before Auth removes this workspace.
    void (async () => {
      const success = action === 'end_shift'
        ? await endShiftAndSignOut()
        : await signOutWithoutEndingShift();
      if (!success) setShowSignOut(true);
    })();
  };

  const confirmBreakdown = async () => {
    if (!currentShift || !breakdownReason) {
      return;
    }

    if (
      await reportBreakdown(
        currentShift.id,
        breakdownReason,
        breakdownComment,
      )
    ) {
      setShowBreakdown(false);
      setShowBreakdownConfirmation(false);
      setBreakdownReason(null);
      setBreakdownComment('');
      setSelectedVehicleId(null);
      setKeysConfirmed(false);
      setActiveTab('trips');
      notifyBreakdownReported();
    }
  };

  const closeBreakdown = () => {
    clearError();
    setShowBreakdown(false);
    setBreakdownReason(null);
    setBreakdownComment('');
  };

  const handleBreakdownPickerClosed = () => {
    if (!openBreakdownConfirmationAfterClose) {
      return;
    }
    setOpenBreakdownConfirmationAfterClose(false);
    setShowBreakdownConfirmation(true);
  };

  const handleBreakdownConfirmationClosed = () => {
    if (!returnToBreakdownPickerAfterClose) {
      return;
    }
    setReturnToBreakdownPickerAfterClose(false);
    setShowBreakdown(true);
  };

  const handleUrgentTimeout = useCallback(async () => {
    if (!urgentTripForModal) {
      return false;
    }
    reportInfo({
      title: 'Час на відповідь завершився',
      message: 'Пропозицію передано логісту для подальших дій.',
    });
    return runUrgentDecision(
      urgentTripForModal,
      () => rejectUrgentTrip(urgentTripForModal.id, 'timeout'),
      // A server worker remains authoritative if this recovery request is slow
      // or fails; an expired offer must not reopen for a new driver decision.
      true,
    );
  }, [rejectUrgentTrip, reportInfo, runUrgentDecision, urgentTripForModal]);

  const urgentTripModal = urgentTripForModal && urgentSecondsLeft !== null ? (
    <UrgentTripModal
      key={urgentTripForModal.id}
      loading={isBusy}
      minimized={urgentModalMinimized}
      onAccept={handleUrgentAccept}
      onClosed={handleUrgentModalClosed}
      onExpand={() => setUrgentModalMinimized(false)}
      onMinimize={() => setUrgentModalMinimized(true)}
      onReject={handleUrgentReject}
      onReportVehicleProblem={handleUrgentVehicleProblem}
      onTimeout={handleUrgentTimeout}
      trip={urgentTripForModal}
      secondsLeft={urgentSecondsLeft}
      visible={urgentModalVisible}
    />
  ) : null;

  const urgentTripAlert = currentUser?.role === 'driver' ? (
    <UrgentTripAlert
      closingTripId={closingUrgentTrip?.trip.id ?? null}
      trip={pendingUrgent}
      secondsLeft={urgentSecondsLeft ?? 0}
    />
  ) : null;

  if (!currentUser || currentUser.role !== 'driver') {
    return (
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        {urgentTripAlert}
        <View style={styles.centered}>
          <Text style={styles.emptyTitle}>Потрібен вхід водія</Text>
          <Text style={styles.emptyText}>Увійдіть до облікового запису водія.</Text>
          <ActionButton onPress={() => void handleExit()}>На головну</ActionButton>
        </View>
      </SafeAreaView>
    );
  }

  if (!currentShift || !currentVehicle) {
    const showForcedNotice =
      lastDriverShift?.endReason === 'logist_forced' &&
      lastDriverShift.id !== dismissedShiftNoticeId;

    return (
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        {urgentTripAlert}
        <Animated.View
          entering={hasChangedDriverPage ? PAGE_ENTER_FROM_LEFT : undefined}
          exiting={PAGE_EXIT_TO_LEFT}
          key="driver-vehicle-selection"
          style={styles.selectionWorkspace}
        >
          <ScrollView
            alwaysBounceVertical
            contentContainerStyle={[styles.container, styles.selectionContent]}
            refreshControl={(
              <RefreshControl
                refreshing={isRefreshingVehicles}
                onRefresh={() => void refreshVehicles()}
                tintColor={colors.primary}
                colors={[colors.primary]}
              />
            )}
          >
            <View style={styles.header}>
              <View>
                <Text style={styles.eyebrow}>ВОДІЙ • НЕ НА ЗМІНІ</Text>
                <Text style={styles.title}>
                  {getAuthUserDisplayName(currentUser)}
                </Text>
              </View>
              <Pressable onPress={() => void handleExit()} style={styles.headerButton}>
                <Text style={styles.headerButtonText}>Вийти</Text>
              </Pressable>
            </View>

            {showForcedNotice ? (
              <View style={styles.noticeCard}>
                <Text style={styles.noticeTitle}>
                  Зміну завершив логіст
                </Text>
                <Text style={styles.noticeText}>
                  Борт звільнено. Якщо це помилка, зв’яжіться з офісом.
                </Text>
                <Pressable
                  onPress={() => setDismissedShiftNoticeId(lastDriverShift?.id ?? null)}
                  style={styles.noticeButton}
                >
                  <Text style={styles.noticeButtonText}>Зрозуміло</Text>
                </Pressable>
              </View>
            ) : null}

            <View style={styles.introCard}>
              <Text style={styles.introTitle}>Початок робочого дня</Text>
              <Text style={styles.introText}>
                Оберіть автомобіль, який ви фізично приймаєте. Завдання надходитимуть
                на телефон через активну зміну цього борта.
              </Text>
            </View>

            {lastVehicle ? (
              <View style={styles.lastVehicleSection}>
                <Text style={styles.sectionEyebrow}>ВАШ ОСТАННІЙ БОРТ</Text>
                <View style={styles.quickVehicleCard}>
                  <View style={styles.quickVehicleCopy}>
                    <Text numberOfLines={2} style={styles.quickVehicleBoard}>
                      {lastVehicle.boardNumber}
                    </Text>
                    <Text style={styles.quickVehicleModel}>{lastVehicle.model}</Text>
                    <Text style={styles.quickVehiclePlate}>{lastVehicle.plateNumber}</Text>
                    <Text
                      style={[
                        styles.quickVehicleStatus,
                        !isLastVehicleAvailable && styles.quickVehicleStatusUnavailable,
                      ]}
                    >
                      {lastVehicleOccupiedShift
                        ? lastVehicleOccupiedBy
                          ? `Борт зайнятий іншим водієм: ${lastVehicleOccupiedBy.fullName}`
                          : 'Борт зайнятий іншим водієм'
                        : lastVehicle.assignedDriverId === currentUser?.id
                          ? 'Закріплено за вами'
                          : lastVehicleAssignedDriver
                            ? `Борт зайнятий іншим водієм: ${lastVehicleAssignedDriver.fullName}`
                          : statusCopy[lastVehicle.operationalStatus]}
                    </Text>
                  </View>
                  <View style={styles.quickAction}>
                    <ActionButton
                      disabled={!isLastVehicleAvailable}
                      onPress={() => openStartConfirmation(lastVehicle.id)}
                    >
                      Прийняти знову
                    </ActionButton>
                  </View>
                </View>
              </View>
            ) : null}

            <View style={styles.listHeader}>
              <Text style={styles.sectionTitle}>Оберіть інший борт</Text>
              <Text style={styles.sectionCounter}>{otherVehicles.length} у списку</Text>
            </View>

            <View style={styles.vehicleList}>
            {otherVehicles.map((vehicle) => {
              const occupiedShift = activeShifts.find(
                (shift) => shift.vehicleId === vehicle.id,
              );
              const occupiedBy = users.find(
                (user) => user.id === occupiedShift?.driverId,
              );
              const isAvailable = isVehicleAvailable(
                vehicle,
                activeShifts,
                currentUser?.id,
              );
              const isSelected = selectedVehicleId === vehicle.id;
              const assignedDriver = vehicle.assignedDriverId
                ? users.find((user) => user.id === vehicle.assignedDriverId)
                : undefined;

              return (
                <Pressable
                  disabled={!isAvailable}
                  key={vehicle.id}
                  onPress={() => {
                    clearError();
                    setSelectedVehicleId(vehicle.id);
                  }}
                  style={({ pressed }) => [
                    styles.vehicleCard,
                    isSelected && styles.vehicleCardSelected,
                    !isAvailable && styles.vehicleCardDisabled,
                    pressed && isAvailable && styles.vehicleCardPressed,
                  ]}
                >
                  <View style={styles.vehicleTopRow}>
                    <View style={styles.vehicleCopy}>
                      <Text style={styles.vehicleBoard}>{vehicle.boardNumber}</Text>
                      <Text style={styles.vehicleModel}>{vehicle.model}</Text>
                    </View>
                    <View style={[styles.radio, isSelected && styles.radioSelected]}>
                      {isSelected ? <View style={styles.radioInner} /> : null}
                    </View>
                  </View>
                  <Text style={styles.vehiclePlate}>{vehicle.plateNumber}</Text>
                  <Text
                    style={[
                      styles.vehicleStatus,
                      !isAvailable && styles.vehicleStatusUnavailable,
                    ]}
                  >
                    {occupiedBy
                      ? `Борт зайнятий іншим водієм: ${occupiedBy.fullName}`
                    : assignedDriver
                      ? `Борт зайнятий іншим водієм: ${assignedDriver.fullName}`
                      : statusCopy[vehicle.operationalStatus]}
                  </Text>
                  {occupiedBy || assignedDriver ? (
                    <Text style={styles.vehicleHelp}>Для звільнення зверніться до логіста.</Text>
                  ) : null}
                </Pressable>
              );
              })}
            </View>

          </ScrollView>

          <View
            style={[
              styles.selectionFooter,
              { paddingBottom: Math.max(insets.bottom, 12) },
            ]}
          >
            <ActionButton
              disabled={
                !selectedVehicle ||
                !isVehicleAvailable(selectedVehicle, activeShifts, currentUser?.id)
              }
              onPress={() => {
                if (selectedVehicle) {
                  openStartConfirmation(selectedVehicle.id);
                }
              }}
            >
              Продовжити з обраним бортом
            </ActionButton>
          </View>
        </Animated.View>

        <DriverModal
          footer={
            <View style={styles.modalFooter}>
              <ActionButton
                disabled={!keysConfirmed}
                loading={isBusy}
                onPress={() => void confirmStartShift()}
              >
                Почати зміну
              </ActionButton>
              <ActionButton
                disabled={isBusy}
                onPress={closeStartConfirmation}
                variant="secondary"
              >
                Скасувати
              </ActionButton>
            </View>
          }
          onClose={closeStartConfirmation}
          title="Почати зміну"
          visible={showStartConfirmation}
        >
          {selectedVehicle ? (
            <>
              <View style={styles.confirmVehicleCard}>
                <Text style={styles.confirmBoard}>{selectedVehicle.boardNumber}</Text>
                <Text style={styles.confirmModel}>{selectedVehicle.model}</Text>
                <Text style={styles.confirmPlate}>{selectedVehicle.plateNumber}</Text>
              </View>
              <Pressable
                onPress={() => setKeysConfirmed((value) => !value)}
                style={styles.checkboxRow}
              >
                <View style={[styles.checkbox, keysConfirmed && styles.checkboxChecked]}>
                  {keysConfirmed ? <Text style={styles.checkmark}>✓</Text> : null}
                </View>
                <Text style={styles.checkboxText}>
                  Підтверджую, що прийняв автомобіль і ключі
                </Text>
              </Pressable>
            </>
          ) : null}
        </DriverModal>
        {urgentTripModal}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      {urgentTripAlert}
      <Animated.View
        entering={hasChangedDriverPage ? PAGE_ENTER_FROM_RIGHT : undefined}
        exiting={PAGE_EXIT_TO_RIGHT}
        key="driver-active-workspace"
        style={styles.workspace}
      >
        <View style={styles.tabPagesViewport}>
          <Animated.View
            style={[
              styles.tabPagesTrack,
              { width: viewportWidth * 2 },
              tabPagesAnimatedStyle,
            ]}
          >
            <View
              accessibilityElementsHidden={activeTab !== 'trips'}
              importantForAccessibility={
                activeTab === 'trips' ? 'auto' : 'no-hide-descendants'
              }
              pointerEvents={activeTab === 'trips' ? 'auto' : 'none'}
              style={[styles.tabPage, { width: viewportWidth }]}
            >
              <ScrollView
                contentContainerStyle={styles.workspaceContent}
                style={styles.tabPageScroll}
              >
                <View style={styles.contentHeading}>
                  <Text style={styles.contentTitle}>Поточний рейс</Text>
                  <Text style={styles.contentHint}>Головна дія завжди показана першою</Text>
                </View>

                {currentTrip ? (
                  <TripCard
                    loading={isBusy}
                    onRequestAdvance={setTripToAdvance}
                    onRequestBreakdown={() => {
                      clearError();
                      setShowBreakdown(true);
                    }}
                    trip={currentTrip}
                  />
                ) : (
                  <View style={styles.waitingCard}>
                    <View style={styles.waitingIcon}>
                      <Text style={styles.waitingIconText}>✓</Text>
                    </View>
                    <Text style={styles.waitingTitle}>Нових рейсів немає</Text>
                    <Text style={styles.waitingText}>
                      Ви на зміні. Нове завдання з’явиться тут автоматично.
                    </Text>
                  </View>
                )}

                <View style={styles.planHeader}>
                  <Text style={styles.sectionTitle}>Мій план на сьогодні</Text>
                  <Text style={styles.sectionCounter}>{planTrips.length} рейси</Text>
                </View>
                <PlanList onOpenTrip={setTripToInspect} trips={planTrips} />
              </ScrollView>
            </View>

            <View
              accessibilityElementsHidden={activeTab !== 'shift'}
              importantForAccessibility={
                activeTab === 'shift' ? 'auto' : 'no-hide-descendants'
              }
              pointerEvents={activeTab === 'shift' ? 'auto' : 'none'}
              style={[styles.tabPage, { width: viewportWidth }]}
            >
              <ScrollView
                contentContainerStyle={styles.workspaceContent}
                style={styles.tabPageScroll}
              >
                <ShiftPanel
                  active={activeTab === 'shift'}
                  shift={currentShift}
                  user={currentUser}
                  vehicle={currentVehicle}
                />
                <View style={styles.shiftNotificationsSpacing}>
                  <PushNotificationSettingsCard />
                  <InAppSoundSettingsCard />
                </View>
              </ScrollView>

              <View style={styles.shiftActionsBar}>
                <ActionButton
                  disabled={isBusy}
                  onPress={() => {
                    clearError();
                    setShowBreakdown(true);
                  }}
                  variant="danger"
                >
                  Повідомити про поломку
                </ActionButton>
                <ActionButton
                  loading={isBusy}
                  onPress={() => {
                    clearError();
                    setShowEndShift(true);
                  }}
                  variant="secondary"
                >
                  Завершити зміну
                </ActionButton>
                <ActionButton disabled={isBusy} onPress={openSignOut} variant="ghost">
                  Вийти з облікового запису
                </ActionButton>
              </View>
            </View>
          </Animated.View>
        </View>

        <View
          style={[
            styles.tabBarDock,
            { paddingBottom: Math.max(insets.bottom - 8, 12) },
          ]}
        >
          <View onLayout={rememberTabBarLayout} style={styles.tabBar}>
            <Animated.View
              pointerEvents="none"
              style={[styles.tabSelectionIndicator, tabSelectionAnimatedStyle]}
            />
            <Pressable
              accessibilityLabel="Відкрити рейси"
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'trips' }}
              hitSlop={6}
              onPress={() => setActiveTab('trips')}
              style={({ pressed }) => [
                styles.tab,
                pressed && styles.tabPressed,
              ]}
            >
              <DriverTabIcon
                fallback="↗"
                name={{
                  ios: 'list.bullet.rectangle',
                  android: 'route',
                  web: 'route',
                }}
                progress={tabProgress}
                tabIndex={0}
              />
              <Animated.Text style={[styles.tabText, tripsTabTextAnimatedStyle]}>
                Рейси
              </Animated.Text>
            </Pressable>
            <Pressable
              accessibilityLabel="Відкрити зміну"
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'shift' }}
              hitSlop={6}
              onPress={() => setActiveTab('shift')}
              style={({ pressed }) => [
                styles.tab,
                pressed && styles.tabPressed,
              ]}
            >
              <DriverTabIcon
                fallback="●"
                name={{
                  ios: 'person.crop.circle',
                  android: 'person',
                  web: 'person',
                }}
                progress={tabProgress}
                tabIndex={1}
              />
              <Animated.Text style={[styles.tabText, shiftTabTextAnimatedStyle]}>
                Зміна
              </Animated.Text>
            </Pressable>
          </View>
        </View>
      </Animated.View>

      {urgentTripModal}

      <ConfirmModal
        confirmLabel={tripToAdvance ? tripActionCopy[tripToAdvance.status]?.label ?? 'Підтвердити' : 'Підтвердити'}
        description={tripToAdvance ? tripActionCopy[tripToAdvance.status]?.confirmation ?? '' : ''}
        loading={isBusy}
        onCancel={() => setTripToAdvance(null)}
        onConfirm={() => void confirmAdvanceTrip()}
        title="Оновити статус рейсу"
        visible={Boolean(tripToAdvance)}
      />

      <ConfirmModal
        confirmLabel="Завершити зміну"
        description={`${currentVehicle.boardNumber} буде звільнено. Майбутні планові рейси залишаться закріпленими за бортом.`}
        loading={isBusy}
        onCancel={() => setShowEndShift(false)}
        onConfirm={() => void confirmEndShift()}
        title="Завершити зміну?"
        visible={showEndShift}
      />

      <SignOutModal
        acknowledged={signOutAcknowledged}
        blockingReason={shiftEndBlockingReason}
        loading={isBusy || isClosingSignOut}
        onCancel={closeSignOut}
        onChangeAcknowledged={setSignOutAcknowledged}
        onClosed={finishSignOutClose}
        onEndShiftAndSignOut={() => requestSignOutAfterClose('end_shift')}
        onReturnToTrips={returnToTripsFromSignOut}
        onSignOutWithoutEnding={() => requestSignOutAfterClose('preserve_shift')}
        vehicle={currentVehicle}
        visible={showSignOut}
      />

      <ReasonPickerModal<BreakdownReason>
        comment={breakdownComment}
        confirmLabel="Повідомити про поломку"
        description="Автомобіль буде переведений у ремонт, зміна завершиться, а незавершені рейси повернуться логісту."
        destructive
        loading={isBusy}
        onCancel={closeBreakdown}
        onClosed={handleBreakdownPickerClosed}
        onChangeComment={setBreakdownComment}
        onConfirm={() => {
          setOpenBreakdownConfirmationAfterClose(true);
          setShowBreakdown(false);
        }}
        onSelect={(reason) => {
          setBreakdownReason(reason);
          if (reason !== 'other') {
            setBreakdownComment('');
          }
        }}
        options={breakdownReasonOptions}
        selectedReason={breakdownReason}
        title="Що сталося з автомобілем?"
        visible={showBreakdown}
      />

      <ConfirmModal
        cancelLabel="Повернутися"
        confirmLabel="Підтвердити поломку"
        description="Борт буде переведено в ремонт, ваша зміна завершиться, а незавершені рейси повернуться логісту."
        destructive
        loading={isBusy}
        onCancel={() => {
          setReturnToBreakdownPickerAfterClose(true);
          setShowBreakdownConfirmation(false);
        }}
        onClosed={handleBreakdownConfirmationClosed}
        onConfirm={() => void confirmBreakdown()}
        title="Підтвердити несправність?"
        visible={showBreakdownConfirmation}
      />

      <TripDetailsModal onClose={() => setTripToInspect(null)} trip={tripToInspect} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, overflow: 'hidden', backgroundColor: colors.canvas },
  workspace: { flex: 1 },
  selectionWorkspace: { flex: 1 },
  container: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 36 },
  selectionContent: { paddingBottom: 126 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14 },
  eyebrow: { color: colors.textSecondary, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  title: { marginTop: 4, color: colors.text, fontSize: 24, fontWeight: '800' },
  headerButton: { borderWidth: 1, borderColor: colors.borderInteractive, borderRadius: 12, backgroundColor: colors.surface, paddingHorizontal: 13, paddingVertical: 10 },
  headerButtonText: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  noticeCard: { marginTop: 18, borderWidth: 1, borderColor: colors.border, borderRadius: 17, backgroundColor: colors.primarySoft, padding: 16 },
  noticeTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  noticeText: { marginTop: 5, color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  noticeButton: { alignSelf: 'flex-start', marginTop: 12, borderWidth: 1, borderColor: colors.borderInteractive, borderRadius: 10, backgroundColor: colors.surface, paddingHorizontal: 12, paddingVertical: 8 },
  noticeButtonText: { color: colors.primary, fontSize: 11, fontWeight: '800' },
  introCard: { marginTop: 22, borderRadius: 19, backgroundColor: colors.primary, padding: 19, ...shadows.card },
  introTitle: { color: colors.onPrimary, fontSize: 18, fontWeight: '800' },
  introText: { marginTop: 7, color: colors.onPrimaryMuted, fontSize: 13, lineHeight: 20 },
  lastVehicleSection: { marginTop: 24 },
  sectionEyebrow: { color: colors.textSecondary, fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  quickVehicleCard: { marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 18, backgroundColor: colors.primarySofter, padding: 16, ...shadows.card },
  quickVehicleCopy: { flex: 1, minWidth: 0 },
  quickVehicleBoard: { color: colors.primary, fontSize: 19, fontWeight: '800' },
  quickVehicleModel: { marginTop: 3, color: colors.textSecondary, fontSize: 12 },
  quickVehiclePlate: { marginTop: 7, color: colors.text, fontSize: 13, fontWeight: '800' },
  quickVehicleStatus: { marginTop: 6, color: colors.success, fontSize: 10, fontWeight: '700' },
  quickVehicleStatusUnavailable: { color: colors.danger },
  quickAction: { width: 118, flexShrink: 0, alignSelf: 'center' },
  listHeader: { marginTop: 27, marginBottom: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  sectionTitle: { color: colors.text, fontSize: 19, fontWeight: '800' },
  sectionCounter: { color: colors.textMuted, fontSize: 12 },
  vehicleList: { gap: 11 },
  vehicleCard: { borderWidth: 1, borderColor: colors.border, borderRadius: 18, backgroundColor: colors.surface, padding: 16, ...shadows.card },
  vehicleCardSelected: { borderWidth: 2, borderColor: colors.primary, padding: 15, backgroundColor: colors.primarySofter },
  vehicleCardDisabled: { opacity: 0.58 },
  vehicleCardPressed: { transform: [{ scale: 0.99 }] },
  vehicleTopRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  vehicleCopy: { flex: 1 },
  vehicleBoard: { color: colors.text, fontSize: 18, fontWeight: '800' },
  vehicleModel: { marginTop: 3, color: colors.textMuted, fontSize: 12 },
  vehiclePlate: { marginTop: 11, color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  vehicleStatus: { marginTop: 6, color: colors.success, fontSize: 11, fontWeight: '700' },
  vehicleStatusUnavailable: { color: colors.danger },
  vehicleHelp: { marginTop: 4, color: colors.dangerStrong, fontSize: 10 },
  radio: { width: 23, height: 23, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.borderInteractive, borderRadius: 99 },
  radioSelected: { borderColor: colors.primary },
  radioInner: { width: 11, height: 11, borderRadius: 99, backgroundColor: colors.primary },
  selectionFooter: { borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: 20, paddingTop: 12 },
  modalFooter: { gap: 10 },
  confirmVehicleCard: { borderRadius: 17, backgroundColor: colors.primary, padding: 18 },
  confirmBoard: { color: colors.onPrimary, fontSize: 25, fontWeight: '800' },
  confirmModel: { marginTop: 4, color: colors.onPrimaryMuted, fontSize: 14 },
  confirmPlate: { marginTop: 13, color: colors.onPrimary, fontSize: 14, fontWeight: '800' },
  checkboxRow: { marginTop: 15, flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 15, backgroundColor: colors.surface, padding: 14 },
  checkbox: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.borderInteractive, borderRadius: 7 },
  checkboxChecked: { borderColor: colors.primary, backgroundColor: colors.primary },
  checkmark: { color: colors.onPrimary, fontSize: 15, fontWeight: '900' },
  checkboxText: { flex: 1, color: colors.textSecondary, fontSize: 13, fontWeight: '700', lineHeight: 19 },
  tabPagesViewport: { flex: 1, overflow: 'hidden' },
  tabPagesTrack: { flex: 1, flexDirection: 'row' },
  tabPage: { height: '100%' },
  tabPageScroll: { flex: 1 },
  workspaceContent: { paddingHorizontal: 16, paddingBottom: 24 },
  shiftActionsBar: {
    gap: 8,
    backgroundColor: colors.canvas,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
  },
  shiftNotificationsSpacing: { gap: 14, marginTop: 14 },
  contentHeading: { marginTop: 8, marginBottom: 12 },
  contentTitle: { color: colors.text, fontSize: 20, fontWeight: '800' },
  contentHint: { marginTop: 3, color: colors.textMuted, fontSize: 11 },
  waitingCard: { alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 21, backgroundColor: colors.surface, paddingHorizontal: 22, paddingVertical: 32, ...shadows.card },
  waitingIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 99, backgroundColor: colors.successSoft },
  waitingIconText: { color: colors.success, fontSize: 23, fontWeight: '900' },
  waitingTitle: { marginTop: 14, color: colors.text, fontSize: 18, fontWeight: '800' },
  waitingText: { marginTop: 6, color: colors.textMuted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  planHeader: { marginTop: 24, marginBottom: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  tabBarDock: {
    backgroundColor: 'transparent',
    paddingHorizontal: 32,
    paddingTop: 10,
  },
  tabBar: {
    width: '100%',
    maxWidth: 312,
    alignSelf: 'center',
    position: 'relative',
    flexDirection: 'row',
    gap: TAB_BAR_GAP,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 28,
    backgroundColor: colors.surface,
    padding: TAB_BAR_PADDING,
    ...shadows.floating,
  },
  tabSelectionIndicator: {
    position: 'absolute',
    top: TAB_BAR_PADDING,
    bottom: TAB_BAR_PADDING,
    left: TAB_BAR_PADDING,
    borderRadius: 22,
    backgroundColor: colors.primary,
  },
  tab: {
    flex: 1,
    zIndex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderRadius: 22,
  },
  tabPressed: { opacity: 0.78 },
  tabIcon: { width: 17, height: 17 },
  tabIconLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabIconFallback: { color: colors.textSecondary, fontSize: 15, fontWeight: '900' },
  tabIconFallbackActive: { color: colors.onPrimary },
  tabText: { color: colors.textSecondary, fontSize: 12, fontWeight: '800' },
  centered: { flex: 1, justifyContent: 'center', gap: 16, padding: 24 },
  emptyTitle: { color: colors.text, fontSize: 24, fontWeight: '800' },
  emptyText: { color: colors.textSecondary, fontSize: 15, lineHeight: 22 },
});
